import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RequestBody } from '../api/requests.js'
import { asInstanceSize, oneOf } from '../api/requests.js'
import type { Environment } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { readEnvFile } from './env-file.js'
import { CloudError } from './errors.js'
import {
  byGeneration,
  fetchInstanceSizes,
  isCurrentGeneration,
  sizeOption,
} from './instance-sizes.js'
import type { Project } from './project.js'
import type { ResolverContext } from './resolvers.js'

/**
 * What `ship` can set up to run a Laravel app's jobs. All three are Laravel's own: a worker runs
 * `queue:work`, Horizon is `artisan horizon`, and a managed queue dispatches through Cloud's
 * Laravel driver.
 */

export const QUEUE_KINDS = ['worker', 'managed', 'horizon'] as const

export type QueueKind = (typeof QUEUE_KINDS)[number]

const HORIZON = 'laravel/horizon'
const AWS_SDK = 'aws/aws-sdk-php'

/**
 * Framework and package code is full of `ShouldQueue` classes, so only the app's own code says
 * anything about whether it queues work.
 */
export async function dispatchesQueuedJobs(root: string): Promise<boolean> {
  const files = await readdir(join(root, 'app'), { recursive: true }).catch(() => [])

  for (const file of files) {
    if (!file.endsWith('.php')) {
      continue
    }

    const contents = await readFile(join(root, 'app', file), 'utf8').catch(() => '')

    if (contents.includes('ShouldQueue')) {
      return true
    }
  }

  return false
}

/** Each option assumes a different queue driver, so follow the one the app is already set up for. */
export async function recommendedQueue(project: Project): Promise<QueueKind> {
  if (project.packages.has(HORIZON)) {
    return 'horizon'
  }

  if (project.packages.has(AWS_SDK) || (await localQueueConnection(project.root)) === 'sqs') {
    return 'managed'
  }

  return 'worker'
}

async function localQueueConnection(root: string): Promise<string | null> {
  for (const file of ['.env', '.env.example']) {
    const connection = (await readEnvFile(join(root, file))).get('QUEUE_CONNECTION')

    if (connection !== undefined) {
      return connection
    }
  }

  return null
}

export async function askQueueKind(
  ui: Ui,
  project: Project,
  current?: QueueKind,
): Promise<QueueKind> {
  const recommended = current ?? (await recommendedQueue(project))

  const options: { value: QueueKind; label: string }[] = [
    { value: 'worker', label: 'Queue worker on the app cluster (database driver)' },
    { value: 'managed', label: `Managed queue (scales its own workers; needs \`${AWS_SDK}\`)` },
    ...(project.packages.has(HORIZON)
      ? [{ value: 'horizon' as const, label: 'Horizon on the app cluster (needs Redis)' }]
      : []),
  ]

  const picked = await ui.select({
    label: 'Queue',
    options: options.map((option) =>
      option.value === recommended ? { ...option, label: `${option.label} (recommended)` } : option,
    ),
    defaultValue: recommended,
  })

  return oneOf(QUEUE_KINDS, picked) ?? recommended
}

type ProcessBody = RequestBody<'/instances/{instance}/background-processes', 'post'>
type QueueBody = RequestBody<'/environments/{environment}/instances', 'post'>

/** The worker `background-process:create` would make with every setting left at its default. */
const WORKER: ProcessBody = {
  type: 'worker',
  processes: 1,
  config: {
    connection: 'database',
    queue: 'default',
    tries: 1,
    backoff: 30,
    sleep: 10,
    rest: 0,
    timeout: 60,
    force: false,
  },
}

const HORIZON_PROCESS: ProcessBody = {
  type: 'custom',
  processes: 1,
  command: 'php artisan horizon',
}

export async function provisionQueue(
  context: ResolverContext,
  kind: QueueKind,
  environment: Environment,
  project: Project | null,
): Promise<void> {
  const { ui } = context

  if (kind === 'managed') {
    return createManagedQueue(context, environment, project)
  }

  if (kind === 'horizon') {
    ui.warning('Horizon needs Redis. Attach a cache to this environment before jobs will run.')
  }

  const instance = environment.instances?.[0]

  if (instance === undefined) {
    throw new CloudError(`Could not find the app cluster of \`${environment.name}\`.`)
  }

  await ui.spin('Creating queue worker...', () =>
    context.client.POST('/instances/{instance}/background-processes', {
      params: { path: { instance } },
      body: kind === 'horizon' ? HORIZON_PROCESS : WORKER,
    }),
  )
}

/** The queue `managed-queue:create` would make with every setting left at its default. */
async function createManagedQueue(
  context: ResolverContext,
  environment: Environment,
  project: Project | null,
): Promise<void> {
  const { ui } = context

  // `ship` deploys straight from the remote, so installing the package here would not reach it.
  if (project !== null && !project.packages.has(AWS_SDK)) {
    ui.warning(
      `Managed queues need \`${AWS_SDK}\`. Require it, then commit and push before jobs will run.`,
    )
  }

  const sizes = byGeneration(
    await ui.spin('Fetching instance sizes...', () => fetchInstanceSizes(context, 'managed_queue')),
  )

  const [first] = sizes

  if (first === undefined) {
    throw new CloudError('Laravel Cloud did not offer any managed queue sizes.')
  }

  const size = context.interactive
    ? await ui.select({ label: 'Size', options: sizes.map(sizeOption), defaultValue: first.name })
    : first.name

  const current = isCurrentGeneration(size)

  const body: QueueBody = {
    name: 'default',
    type: 'managed_queue',
    size: asInstanceSize(size),
    scaling_type: 'custom',
    // The previous generation always scales to zero and rejects a minimum outright.
    ...(current ? { min_replicas: 1 } : {}),
    max_replicas: 3,
    // Polling is the previous generation's scaling control; the current one ignores it.
    ...(current ? {} : { polling_interval: 5 }),
    // No visibility or shutdown timeout: Cloud chooses them, and applies custom ones only for
    // organizations with the advanced managed queues entitlement.
    background_processes: [
      {
        type: 'worker',
        processes: 1,
        config: { connection: 'cloud', queue: 'default', backoff: 0, tries: 1, timeout: 60 },
      },
    ],
  }

  await ui.spin('Creating managed queue...', () =>
    context.client.POST('/environments/{environment}/instances', {
      params: { path: { environment: environment.id } },
      body,
    }),
  )
}
