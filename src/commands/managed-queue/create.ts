import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { RequestBody } from '../../api/requests.js'
import { asInstanceSize } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli, isTrue } from '@laravel/baton/oclif'
import { neededPackage, requirePackage } from '../../core/composer.js'
import { CloudError } from '../../core/errors.js'
import type { Form } from '@laravel/baton/core'
import {
  byGeneration,
  fetchInstanceSizes,
  isCurrentGeneration,
  sizeOption,
} from '../../core/instance-sizes.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { InstanceModel } from '../../models/instance.js'
import type { Instance } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { cloud } from '../../core/laravel-cli.js'

/** A managed queue dispatches through the AWS SDK, so the application has to have it. */
/** What each framework dispatches to a managed queue with; no other stack can use one. */
const QUEUE_PACKAGES = {
  laravel: ['aws/aws-sdk-php'],
  symfony: ['laravel/laravel-cloud-symfony'],
} as const

const SYMFONY_BUNDLE = 'Laravel\\Cloud\\Symfony\\LaravelCloudBundle'

type Body = RequestBody<'/environments/{environment}/instances', 'post'>

const ENTITLEMENT =
  'Needs the advanced managed queues entitlement; left out, Laravel Cloud chooses it'
const LEFT_TO_CLOUD =
  'Leave empty to let Laravel Cloud choose; a custom value needs the advanced managed queues entitlement.'

export default class ManagedQueueCreate extends CloudCommand {
  static override description = 'Create a new managed queue'

  static override aliases = ['queue:create']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'managed-queue:create',
    'managed-queue:create --name=emails --max-workers=5',
    'managed-queue:create --name=orders --fifo',
  )

  static override flags = {
    name: Flags.string({ description: 'Queue name' }),
    size: Flags.string({
      description: `Instance size (see the Managed queue group in ${cloud()} instance:sizes)`,
    }),
    'max-workers': Flags.string({
      description: 'Most workers to run at once under load; the queue scales to zero when idle',
    }),
    'visibility-timeout': Flags.string({
      description: `Visibility timeout in seconds (0-43200). ${ENTITLEMENT}`,
    }),
    'polling-interval': Flags.string({
      description: 'Seconds between checks for whether to scale (1-60)',
    }),
    'shutdown-timeout': Flags.string({
      description: `Seconds a worker has to finish its job before it is stopped. ${ENTITLEMENT}`,
    }),
    fifo: Flags.boolean({
      description: 'Create a FIFO queue, which runs jobs in order and exactly once',
    }),
  }

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueCreate)
    const { ui, client, context } = await this.begin('Create Managed Queue', flags)

    await offerToInstallPackage(ui)

    const form = this.form(ui, { flags, args })

    const environment = await resolveEnvironment(context, args.environment)

    const queue = await form.submit(async () => {
      const fifo = await form.field<boolean>('fifo', {
        prompt: (current) =>
          ui.confirm({
            label: 'Create a FIFO queue?',
            hint: 'Runs jobs in order, exactly once',
            defaultValue: current ?? false,
          }),
        fallback: () => false,
        // The form reads a flag as text, so `--fifo` arrives as "true", not `true`.
        parse: isTrue,
      })

      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Queue name',
            hint: fifo
              ? 'Without the .fifo suffix, which Laravel Cloud adds'
              : 'Must match the queue name your application dispatches to',
            defaultValue: current ?? 'default',
            required: true,
          }),
      })

      const sizes = await ui.spin('Fetching instance sizes...', () =>
        fetchInstanceSizes(context, 'managed_queue'),
      )

      const size = await form.field<string>('size', {
        prompt: () => ui.select({ label: 'Size', options: byGeneration(sizes).map(sizeOption) }),
      })

      const current = isCurrentGeneration(size)

      const maxReplicas = await count(form, ui, {
        key: 'max_replicas',
        flag: 'max-workers',
        label: 'Maximum workers',
        fallback: 3,
        min: 1,
      })

      const visibilityTimeout = await queueTimeout(form, ui, {
        key: 'visibility_timeout',
        flag: 'visibility-timeout',
        label: 'Visibility timeout (seconds)',
        hint: `How long an in-flight job is hidden from other workers (0-43200). ${LEFT_TO_CLOUD}`,
        min: 0,
        max: 43200,
      })

      // Polling is the previous generation's scaling control; Cloud excludes the field for a
      // current-generation queue, so asking would be a question with no effect.
      const pollingInterval = current
        ? null
        : await count(form, ui, {
            key: 'polling_interval',
            flag: 'polling-interval',
            label: 'Polling interval (seconds)',
            hint: 'How often to check queue pressure for scaling decisions (0-60)',
            fallback: 5,
            min: 0,
            max: 60,
          })

      // A warning rather than a refusal: which generation an organization is on is not the
      // caller's choice, so a script that passes the flag is not wrong, it is just ignored here.
      if (current && flags['polling-interval'] !== undefined) {
        ui.warning(
          `Laravel Cloud ignores --polling-interval for ${size}, which is a current-generation size.`,
        )
      }

      const shutdownTimeout = await queueTimeout(form, ui, {
        key: 'shutdown_timeout',
        flag: 'shutdown-timeout',
        label: 'Shutdown timeout (seconds)',
        hint: `Grace period for workers to finish their current job before terminating. ${LEFT_TO_CLOUD}`,
        min: 1,
      })

      const backoff = await count(form, ui, {
        key: 'config.backoff',
        flag: 'backoff',
        label: 'Backoff',
        hint: 'Number of seconds to wait before retrying a failed job.',
        fallback: 0,
        min: 0,
        required: true,
      })

      const tries = await count(form, ui, {
        key: 'config.tries',
        flag: 'tries',
        label: 'Tries',
        hint: 'Number of times a job should be attempted',
        fallback: 1,
        min: 1,
        required: true,
      })

      const timeout = await count(form, ui, {
        key: 'config.timeout',
        flag: 'timeout',
        label: 'Timeout',
        hint: 'Number of seconds a job can run before timing out',
        fallback: 60,
        min: 0,
        required: true,
      })

      return ui.spin('Creating managed queue...', () =>
        createQueue(client, environment.id, {
          name,
          type: 'managed_queue',
          // Left out rather than false, so a standard queue sends what it always has.
          ...(fifo ? { fifo: true } : {}),
          size: asInstanceSize(size),
          scaling_type: 'custom',
          // The previous generation always scales to zero and rejects a minimum outright.
          ...(current ? { min_replicas: 1 } : {}),
          max_replicas: maxReplicas,
          ...(visibilityTimeout === null ? {} : { visibility_timeout: visibilityTimeout }),
          ...(pollingInterval === null ? {} : { polling_interval: pollingInterval }),
          ...(shutdownTimeout === null ? {} : { shutdown_timeout: shutdownTimeout }),
          background_processes: [
            {
              type: 'worker',
              processes: 1,
              config: { connection: 'cloud', queue: name, backoff, tries, timeout },
            },
          ],
        }),
      )
    })

    this.respond(queue)

    ui.success(`Managed queue \`${queue.name}\` created.`)
  }
}

/**
 * Running `composer require` in someone's repository is not something to do unasked, so a run
 * with nobody there skips it. The queue is created either way.
 */
async function offerToInstallPackage(ui: Ui): Promise<void> {
  const name = await neededPackage(QUEUE_PACKAGES)

  if (name === null) {
    return
  }

  ui.warning(`The \`${name}\` package is required to use a managed queue.`)

  if (!(await ui.confirm({ label: 'Install it now?' }))) {
    return
  }

  await ui.spin(`Installing \`${name}\`...`, () => requirePackage(name))

  // The package has no Flex recipe, so nothing registers the bundle for you.
  if (name === QUEUE_PACKAGES.symfony[0]) {
    ui.info(`Register \`${SYMFONY_BUNDLE}\` in \`config/bundles.php\`.`)
  }
}

type Count = {
  key: string
  flag: string
  label: string
  hint?: string
  fallback: number
  min: number
  max?: number
  required?: boolean
}

const count = (form: Form, ui: Ui, options: Count): Promise<number> =>
  form.field<number>(options.key, {
    flag: options.flag,
    prompt: async (current) =>
      (await ui.number({
        label: options.label,
        defaultValue: current ?? options.fallback,
        min: options.min,
        required: options.required ?? false,
        ...(options.hint === undefined ? {} : { hint: options.hint }),
        ...(options.max === undefined ? {} : { max: options.max }),
      })) ?? options.fallback,
    fallback: () => options.fallback,
    parse: Number,
  })

/**
 * Cloud applies a custom timeout only for organizations with the advanced managed queues
 * entitlement and chooses its own otherwise, so one is sent only when someone gave it: never as a
 * default, and not for an empty answer. The empty answer is kept as null, which the form counts as
 * answered, so a 422 on another field doesn't ask again.
 */
const queueTimeout = (
  form: Form,
  ui: Ui,
  options: Omit<Count, 'fallback' | 'required'>,
): Promise<number | null> =>
  form.field<number | null>(options.key, {
    flag: options.flag,
    prompt: async (current) =>
      (await ui.number({
        label: options.label,
        hint: options.hint ?? '',
        min: options.min,
        required: false,
        ...(current === undefined || current === null ? {} : { defaultValue: current }),
        ...(options.max === undefined ? {} : { max: options.max }),
      })) ?? null,
    fallback: () => null,
    parse: Number,
  })

async function createQueue(
  client: CloudClient,
  environmentId: string,
  body: Body,
): Promise<Instance> {
  const { data } = await client.POST('/environments/{environment}/instances', {
    params: { path: { environment: environmentId } },
    body,
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created managed queue.')
  }

  return InstanceModel.fromResource(data.data)
}
