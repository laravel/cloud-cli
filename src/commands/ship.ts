import { Flags } from '@oclif/core'
import type { CloudClient } from '../api/client.js'
import { oneOf, type RequestBody } from '../api/requests.js'
import type { components } from '../api/schema.js'
import { updateCommands } from '../core/build-deploy-commands.js'
import { CloudCommand } from '../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { customVariables } from '../core/env-file.js'
import { CloudError } from '../core/errors.js'
import {
  attachToEnvironment,
  createDatabaseCluster,
  createSchema,
  pickSchema,
  createWebsocketApplication,
  createWebsocketCluster,
  databaseFrom,
  DEFAULT_WORD,
  type DatabaseChoice as DatabaseFlag,
  derivedName,
} from '../core/provision.js'
import { detectProject, projectRoot, speaksPusher, type Project } from '../core/project.js'
import { fetchRegions } from '../core/regions.js'
import { remoteRepo } from '../core/git.js'
import {
  askQueueKind,
  dispatchesQueuedJobs,
  provisionQueue,
  QUEUE_KINDS,
  type QueueKind,
} from '../core/queue-worker.js'
import {
  detectProvider,
  SOURCE_PROVIDER_LABELS,
  SOURCE_PROVIDERS,
} from '../core/source-providers.js'
import { ensureRemoteGitRepo } from '../core/remote-repo.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import type { ResolverContext } from '../core/resolvers.js'
import { resolveApplication } from '../core/resolvers.js'
import { ApplicationModel, applicationUrl } from '../models/application.js'
import type { Application, Environment } from '../models/types.js'
import { link } from '@laravel/baton/callout'
import type { Ui } from '../ui/headless.js'
import { allOf } from '@laravel/baton/core'
import { fetchApplications } from '../core/resolvers.js'
import { cloud } from '../core/laravel-cli.js'

/**
 * From a checkout to a running application in one command.
 *
 * Two quite different runs live in here. **Interactively** it creates the application and then
 * asks what to switch on, offering a database and a WebSocket cluster only when the project looks
 * like it wants them. **Headlessly** it decides for you — scheduler on for PHP, Octane if the project has
 * it, a MySQL cluster at the Dev preset (Postgres where MySQL isn't offered) for a Laravel app, Cloud's
 * scale to zero kept unless a worker queue would sleep with it, a WebSocket cluster if Reverb is
 * installed — because a script has nobody to ask. Other stacks get a database only when `--database`
 * names one, since plenty of them (a front end, a Go service) have no use for it. A queue is the
 * exception: headless runs create one only when `--queue` names it, since nothing in a checkout
 * says which of three it should be.
 *
 * That second path is the one to know about: `ship -n` provisions billable infrastructure. It is
 * what the flags are for.
 */

type UpdateInstance = RequestBody<'/instances/{instance}', 'patch'>
type UpdateEnvironment = RequestBody<'/environments/{environment}', 'patch'>

/** What `--database` said (`none`, a word, or nothing), and the preset to create it at. */
type DatabaseChoice = { requested: DatabaseFlag; preset: string | undefined }

export default class Ship extends CloudCommand {
  static override description = 'Ship a new application to Laravel Cloud'

  static override examples = cli(
    'ship',
    'ship --name=store --region=us-east-2 --database=mysql --no-interaction',
  )

  static override flags = {
    database: Flags.string({
      description: `Database type or alias (postgres, postgres<version>, mysql, none, or a type from \`${cloud()} database-cluster:types\`). Unversioned aliases use the newest available version. Default: mysql (postgres where MySQL is not offered) for Laravel apps, none otherwise`,
    }),
    'database-preset': Flags.string({
      description:
        'Database preset, as Cloud offers it for the type and region (dev, prod, scale). Default: dev, or the first offered',
    }),
    name: Flags.string({ description: 'Application name. Default: derived from the repository' }),
    region: Flags.string({
      description: `Region (see ${cloud()} region:list). Default: most-used, or us-east-2`,
    }),
    'root-directory': Flags.string({
      description: 'Repository subdirectory containing the app (monorepos)',
    }),
    'build-command': Flags.string({ description: 'Build command to run on deploy' }),
    entrypoint: Flags.string({
      description:
        'Entrypoint, such as ./cmd/server for a Go package. Default: detected by Laravel Cloud',
    }),
    cluster: Flags.string({
      description: `Dedicated cluster ID to deploy to (see ${cloud()} dedicated-cluster:list)`,
    }),
    queue: Flags.string({
      description:
        'Queue to set up for a Laravel app: worker, managed or horizon. Default: none when non-interactive',
      options: [...QUEUE_KINDS],
    }),
    'source-provider': Flags.string({
      description:
        'Source provider (github, github_enterprise, gitlab, gitlab_self_hosted, bitbucket). Default: detected from the origin remote',
    }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(Ship)
    const { ui, client, context } = await this.begin('Ship Application to Laravel Cloud', flags)
    const rootDirectory = normalizeRoot(flags['root-directory'])
    const requestedQueue = oneOf(QUEUE_KINDS, flags.queue)

    // Ahead of everything, so a run that cannot have the queue it named creates nothing at all.
    if (requestedQueue !== undefined && !offered(await detect(rootDirectory)).queue) {
      throw new CloudError(
        '--queue sets up a Laravel queue, and this is not a Laravel application.',
      )
    }

    // Ahead of everything, so a run that cannot have the database it named creates nothing at all.
    const database = databaseFrom(asString(flags.database))
    const preset = asString(flags['database-preset'])

    await ensureRemoteGitRepo(ui, this.isInteractive)

    const repository = await remoteRepo()

    const existing = await ui.spin('Checking for an existing application...', () =>
      applicationsFor(client, repository, rootDirectory),
    )

    const chosen = await this.handleExisting(ui, existing, rootDirectory)

    if (chosen !== null) {
      await this.runSubcommand('deploy', [chosen])

      return
    }

    const application = await this.createApplication(ui, context, {
      repository,
      rootDirectory,
      flags,
    })

    await this.trySetAvatar(client, application.id, rootDirectory)

    ui.success(`Application \`${application.name}\` created.`)

    // Re-fetched so the organization and the default environment are on it, which is what the
    // dashboard URL is built from.
    const whole = await resolveApplication(context, application.id, { announce: false })
    const environment = await resolveEnvironment(context, whole.defaultEnvironmentId ?? undefined, {
      application: whole,
      announce: false,
    })

    let queue: QueueKind | null

    if (this.isInteractive) {
      await this.pushEnvironmentVariables(ui, client, environment, rootDirectory)
      queue = await this.askWhatToEnable(
        ui,
        context,
        whole,
        environment,
        rootDirectory,
        requestedQueue,
        { requested: database, preset },
      )

      ui.callout('Dashboard', [link(applicationUrl(whole))])

      if (!(await ui.confirm({ label: 'Deploy the application?' }))) {
        return
      }

      if (await ui.confirm({ label: 'Edit the build and deploy commands first?' })) {
        await updateCommands(client, ui, environment)
      }
    } else {
      queue = requestedQueue ?? null

      await this.applyOpinionatedOptions(
        ui,
        context,
        whole,
        environment,
        rootDirectory,
        { requested: database, preset },
        queue,
      )

      if (queue !== null) {
        await provisionQueue(context, queue, environment, await detect(rootDirectory))
      }
    }

    // Ahead of the hand-off, not after it: `deploy` ends the process on a JSON run, so a summary
    // written afterwards would only ever appear when nobody was reading it as data.
    this.emitJson({
      application_id: whole.id,
      environment_id: environment.id,
      url: environment.url,
      ...(queue === null ? {} : { queue }),
      ...(queue === null && (await this.queuesJobs(rootDirectory))
        ? {
            suggestions: [
              `The app has queued jobs but no queue worker. Create one with ${cloud()} background-process:create ${environment.instances?.[0] ?? '<instance>'} --type=worker or ${cloud()} managed-queue:create ${environment.id}.`,
            ],
          }
        : {}),
    })

    await this.runSubcommand('deploy', [whole.id, environment.name])

    ui.success('Shipped!')
  }

  /**
   * A repository can hold an application per root directory, so only the ones rooted at the same
   * place are duplicates of what is about to be created.
   */
  protected async handleExisting(
    ui: Ui,
    existing: readonly Application[],
    rootDirectory: string | null,
  ): Promise<string | null> {
    if (existing.length === 0) {
      return null
    }

    const where =
      rootDirectory === null
        ? 'this repository'
        : `this repository with root directory \`${rootDirectory}\``

    if (!this.isInteractive) {
      throw new CloudError(
        `An application already exists for ${where}. Run \`${cloud()} deploy\` to deploy it. Existing: ${existing
          .map((application) => application.id)
          .join(', ')}.`,
      )
    }

    ui.info(
      `Found ${existing.length === 1 ? 'an application' : `${existing.length} applications`} for ${where}.`,
    )

    const picked = await ui.select({
      label: 'Application',
      options: [
        { value: 'new', label: 'Create a new application' },
        ...existing.map((application) => ({
          value: application.id,
          label: `Deploy ${application.name}`,
        })),
      ],
    })

    return picked === 'new' ? null : picked
  }

  protected async createApplication(
    ui: Ui,
    context: ResolverContext,
    input: {
      repository: string
      rootDirectory: string | null
      flags: Record<string, unknown>
    },
  ): Promise<Application> {
    const form = this.form(ui, { flags: input.flags })
    const fallbackName = input.repository.split('/').at(-1) ?? ''

    return form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Application name',
            defaultValue: current ?? fallbackName,
            required: true,
          }),
        fallback: () => fallbackName,
      })

      const region = await form.field<string>('region', {
        prompt: async (current) => {
          const regions = await ui.spin('Fetching regions...', () => fetchRegions(context))

          return ui.select({
            label: 'Region',
            options: regions,
            defaultValue: current ?? (await this.defaultRegion(context)),
          })
        },
        fallback: () => this.defaultRegion(context),
      })

      // A field like the others, so a retry after a rejected name does not ask for it again.
      const provider = await form.field<string>('source_control_provider_type', {
        flag: 'source-provider',
        parse: (raw) => this.namedProvider(raw),
        prompt: async () => (await this.detectedProvider(input.repository)) ?? this.askProvider(ui),
        fallback: async () => (await this.detectedProvider(input.repository)) ?? 'github',
      })

      // Never asked for, but declared so a rejection can name the value we sent.
      form.declare('root_directory')

      const buildCommand = form.declare('build_command')
      const entrypoint = form.declare('entrypoint')
      const clusterId = form.declare('cluster_id', { flag: 'cluster' })

      return ui.task({ label: 'Creating application' }, () =>
        create(context.client, {
          name,
          repository: input.repository,
          region: region as components['schemas']['CloudRegion'],
          source_control_provider_type:
            provider as components['schemas']['SourceControlProviderType'],
          ...(input.rootDirectory === null ? {} : { root_directory: input.rootDirectory }),
          ...(buildCommand === undefined || buildCommand === ''
            ? {}
            : { build_command: buildCommand }),
          ...(entrypoint === undefined || entrypoint === '' ? {} : { entrypoint }),
          ...(clusterId === undefined || clusterId === '' ? {} : { cluster_id: clusterId }),
        }),
      )
    })
  }

  /** Whichever region the organization already uses most, since a new application belongs beside the others. */
  protected async defaultRegion(context: ResolverContext): Promise<string> {
    const { defaultRegion } = await import('../core/default-region.js')

    return defaultRegion(context)
  }

  /** What `--source-provider` names, refused by name when it is none of them. */
  protected namedProvider(flag: string): string {
    const named = oneOf(Object.values(SOURCE_PROVIDERS), flag)

    if (named === undefined) {
      throw new CloudError(
        `Unknown source provider [${flag}]. Use one of: ${Object.values(SOURCE_PROVIDERS).join(', ')}`,
      )
    }

    return named
  }

  /** The provider the git remote points at, when the repository being shipped is this checkout. */
  protected async detectedProvider(repository: string): Promise<string | null> {
    return repository === (await remoteRepo()) ? detectProvider() : null
  }

  protected askProvider(ui: Ui): Promise<string> {
    return ui.select({
      label: 'Source provider',
      options: Object.entries(SOURCE_PROVIDER_LABELS).map(([value, label]) => ({ value, label })),
      defaultValue: SOURCE_PROVIDERS.github,
    })
  }

  /** A nice bonus, never a reason to stop: an icon Cloud rejects leaves the application without one. */
  protected async trySetAvatar(
    client: CloudClient,
    applicationId: string,
    rootDirectory: string | null,
  ): Promise<void> {
    try {
      const { avatarCandidates, uploadAvatar } = await import('../core/avatars.js')
      const [path] = await avatarCandidates(await projectRoot(rootDirectory))

      if (path === undefined) {
        return
      }

      await uploadAvatar(client, applicationId, path)
    } catch {
      // Nothing here is worth failing a ship over.
    }
  }

  /** The variables someone added to their own environment file, offered to go up with the application. */
  protected async pushEnvironmentVariables(
    ui: Ui,
    client: CloudClient,
    environment: Environment,
    rootDirectory: string | null,
  ): Promise<void> {
    const variables = await customVariables(
      await projectRoot(rootDirectory),
      await detect(rootDirectory),
    )

    const custom = [...variables.keys()]

    if (custom.length === 0) {
      return
    }

    const chosen = await ui.multiselect({
      label: 'Add local environment variables to the Cloud environment?',
      options: custom.map((key) => ({ value: key, label: key })),
    })

    if (chosen.length === 0) {
      return
    }

    await ui.task({ label: 'Adding variables' }, async () => {
      await client.POST('/environments/{environment}/variables', {
        params: { path: { environment: environment.id } },
        body: {
          method: 'set',
          variables: chosen.map((key) => ({ key, value: variables.get(key) ?? '' })),
        },
      })
    })
  }

  /** Whether a Laravel app's own code queues work, which is the case for setting up a queue. */
  protected async queuesJobs(rootDirectory: string | null): Promise<boolean> {
    return (
      offered(await detect(rootDirectory)).queue &&
      dispatchesQueuedJobs(await projectRoot(rootDirectory))
    )
  }

  /**
   * The interactive half: a multiselect of what this project could use, then the ones picked.
   * Returns the queue it set up, if any.
   */
  protected async askWhatToEnable(
    ui: Ui,
    context: ResolverContext,
    application: Application,
    environment: Environment,
    rootDirectory: string | null,
    requestedQueue: QueueKind | undefined,
    database: DatabaseChoice,
  ): Promise<QueueKind | null> {
    const project = await detect(rootDirectory)
    const offer = offered(project)

    const options = [
      ...(offer.scheduler ? [{ value: 'scheduler', label: 'Scheduler' }] : []),
      { value: 'scale_to_zero', label: 'Scale to zero' },
      ...(database.requested === 'none' ? [] : [{ value: 'database', label: 'Database cluster' }]),
      ...(offer.inertiaSsr ? [{ value: 'inertia_ssr', label: 'Inertia SSR' }] : []),
      ...(offer.octane ? [{ value: 'octane', label: 'Laravel Octane' }] : []),
      ...(offer.websockets ? [{ value: 'websockets', label: 'WebSocket cluster' }] : []),
      ...(offer.queue ? [{ value: 'queue', label: 'Queue' }] : []),
    ]

    const picked = await ui.multiselect({
      label: 'Enable any of these?',
      options,
      defaultValues: [
        'scale_to_zero',
        // Naming a database or its preset on the command line is asking for one.
        ...(database.requested === 'none' ||
        (database.requested === undefined && database.preset === undefined)
          ? []
          : ['database']),
        ...(offer.queue && (requestedQueue !== undefined || (await this.queuesJobs(rootDirectory)))
          ? ['queue']
          : []),
      ],
    })

    const queue =
      picked.includes('queue') && project !== null
        ? await askQueueKind(ui, project, requestedQueue)
        : null

    if (queue !== null && queue !== 'managed' && picked.includes('scale_to_zero')) {
      ui.warning(
        'Queue workers on the app cluster stop while it is scaled to zero, so jobs wait for the next request.',
      )
    }

    const instance: UpdateInstance = {
      ...(picked.includes('scheduler') ? { uses_scheduler: true } : {}),
      ...(picked.includes('octane') ? { uses_octane: true } : {}),
      ...(picked.includes('inertia_ssr') ? { uses_inertia_ssr: true } : {}),
    }

    if (picked.includes('scale_to_zero')) {
      instance.hibernation_timeout =
        (await ui.number({
          label: 'Scale to zero after',
          hint: 'Minutes without a request before the application sleeps (1-60)',
          defaultValue: 5,
          min: 1,
          max: 60,
          required: true,
        })) ?? 5
    } else {
      // Cloud turns scale to zero on for a new environment, so leaving it unticked has to say so.
      instance.hibernation_timeout = null
    }

    const environmentBody: UpdateEnvironment = {}

    if (picked.includes('database')) {
      const schemaId = await this.provisionDatabase(ui, context, application, database)

      if (schemaId !== null) {
        environmentBody.database_schema_id = schemaId
      }
    }

    if (picked.includes('websockets')) {
      const applicationId = await this.provisionWebsockets(ui, context, application)

      if (applicationId !== null) {
        environmentBody.websocket_application_id = applicationId
      }
    }

    await this.applySettings(
      ui,
      context.client,
      application,
      environment,
      instance,
      environmentBody,
    )

    if (queue !== null) {
      await provisionQueue(context, queue, environment, project)
    }

    return queue
  }

  /** The headless half: the same decisions, made rather than asked. */
  protected async applyOpinionatedOptions(
    ui: Ui,
    context: ResolverContext,
    application: Application,
    environment: Environment,
    rootDirectory: string | null,
    database: DatabaseChoice,
    queue: QueueKind | null,
  ): Promise<void> {
    const offer = offered(await detect(rootDirectory))

    const instance: UpdateInstance = offer.scheduler
      ? { uses_scheduler: true, uses_octane: offer.octane }
      : {}

    // Cloud leaves a new environment's scale to zero on, but a worker on the app cluster stops
    // while it sleeps, so its jobs would wait for the next web request.
    if (queue === 'worker' || queue === 'horizon') {
      instance.hibernation_timeout = null
    }

    const environmentBody: UpdateEnvironment = {}

    // Laravel expects a database out of the box; other stacks get one only when it is named, as
    // with `new`, so a front end or a Go service shipped from CI is not billed for a cluster.
    const word =
      database.requested === 'none'
        ? null
        : (database.requested ??
          (offer.database || database.preset !== undefined ? DEFAULT_WORD : null))

    if (word !== null) {
      const cluster = await ui.spin('Creating database cluster...', () =>
        createDatabaseCluster(context, {
          ...word,
          preset: database.preset,
          name: derivedName(application.name, 'database'),
          region: application.region,
        }),
      )

      const schema = await ui.spin('Creating database...', () =>
        createSchema(context.client, cluster.id, derivedName(application.name, 'main')),
      )

      environmentBody.database_schema_id = schema.id
    }

    if (offer.reverb) {
      const websocketCluster = await ui.spin('Creating WebSocket cluster...', () =>
        createWebsocketCluster(context, {
          name: derivedName(application.name, 'websockets'),
          region: application.region,
        }),
      )

      const websocketApplication = await ui.spin('Creating WebSocket application...', () =>
        createWebsocketApplication(
          context.client,
          websocketCluster.id,
          derivedName(application.name, 'websockets'),
        ),
      )

      environmentBody.websocket_application_id = websocketApplication.id
    }

    await this.applySettings(
      ui,
      context.client,
      application,
      environment,
      instance,
      environmentBody,
    )
  }

  protected async provisionDatabase(
    ui: Ui,
    context: ResolverContext,
    application: Application,
    database: DatabaseChoice,
  ): Promise<string | null> {
    const { resolveDatabaseCluster } = await import('../core/resolve-database-cluster.js')
    const { fetchDatabaseClusters } = await import('../core/resolve-database-cluster.js')
    const clusters = await ui.spin('Fetching database clusters...', () =>
      allOf((page) => fetchDatabaseClusters(context, page), 'database clusters'),
    )

    if (clusters.length === 0) {
      if (!(await ui.confirm({ label: 'No database clusters yet. Create one?' }))) {
        return null
      }

      const cluster = await ui.spin('Creating database cluster...', () =>
        createDatabaseCluster(context, {
          ...(database.requested === undefined || database.requested === 'none'
            ? DEFAULT_WORD
            : database.requested),
          preset: database.preset,
          name: derivedName(application.name, 'database'),
          region: application.region,
        }),
      )

      const schema = await ui.spin('Creating database...', () =>
        createSchema(context.client, cluster.id, derivedName(application.name, 'main')),
      )

      return schema.id
    }

    const cluster = await resolveDatabaseCluster(context)
    const picked = await pickSchema(ui, cluster, derivedName(application.name, 'main'))

    if (typeof picked !== 'string') {
      return picked.id
    }

    const schema = await ui.spin('Creating database...', () =>
      createSchema(context.client, cluster.id, picked),
    )

    return schema.id
  }

  protected async provisionWebsockets(
    ui: Ui,
    context: ResolverContext,
    application: Application,
  ): Promise<string | null> {
    const { fetchWebsocketClusters, resolveWebsocketCluster } =
      await import('../core/resolve-websocket.js')
    const clusters = await ui.spin('Fetching WebSocket clusters...', () =>
      allOf((page) => fetchWebsocketClusters(context, page), 'WebSocket clusters'),
    )

    const cluster =
      clusters.length === 0
        ? await ui.spin('Creating WebSocket cluster...', () =>
            createWebsocketCluster(context, {
              name: derivedName(application.name, 'websockets'),
              region: application.region,
            }),
          )
        : await resolveWebsocketCluster(context)

    const created = await ui.spin('Creating WebSocket application...', () =>
      createWebsocketApplication(
        context.client,
        cluster.id,
        derivedName(application.name, 'websockets'),
      ),
    )

    return created.id
  }

  protected async applySettings(
    ui: Ui,
    client: CloudClient,
    application: Application,
    environment: Environment,
    instance: UpdateInstance,
    body: UpdateEnvironment,
  ): Promise<void> {
    const instanceId = environment.instances?.[0]

    if (Object.keys(instance).length > 0 && instanceId !== undefined) {
      await ui.spin('Updating instance...', async () => {
        await client.PATCH('/instances/{instance}', {
          params: { path: { instance: instanceId } },
          body: instance,
        })
      })
    }

    await attachToEnvironment(ui, client, { applicationId: application.id, environment }, body)
  }
}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** The API stores the directory without a trailing slash, which is what shell completion gives you. */
const normalizeRoot = (value: string | undefined): string | null => {
  const trimmed = (value ?? '').replace(/\/+$/, '')

  return trimmed === '' ? null : trimmed
}

const detect = async (rootDirectory: string | null): Promise<Project | null> =>
  detectProject(await projectRoot(rootDirectory))

/**
 * Cloud runs scheduled tasks for PHP applications only, and Octane, Inertia SSR and every queue
 * `ship` can set up are Laravel's. Anywhere else they are settings that do nothing, and offering
 * one reads as a feature.
 *
 * A WebSocket cluster is offered to any app with a Pusher SDK, but created headlessly only for
 * Reverb: a Pusher SDK may be talking to Pusher itself, and a cluster is billed.
 */
function offered(project: Project | null): {
  scheduler: boolean
  /** Whether a headless run creates a database nobody named. */
  database: boolean
  octane: boolean
  inertiaSsr: boolean
  websockets: boolean
  reverb: boolean
  queue: boolean
} {
  const laravel = project?.framework === 'laravel'
  const packages = project?.packages ?? new Set<string>()

  return {
    scheduler: project?.runtime === 'php',
    database: laravel,
    octane: laravel && packages.has('laravel/octane'),
    inertiaSsr: laravel && packages.has('inertiajs/inertia-laravel'),
    websockets: speaksPusher(project),
    reverb: packages.has('laravel/reverb'),
    queue: laravel,
  }
}

type CreateBody = RequestBody<'/applications', 'post'>

async function create(client: CloudClient, body: CreateBody): Promise<Application> {
  const { data } = await client.POST('/applications', { body })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created application.')
  }

  return ApplicationModel.fromResource(data.data, data.included)
}

async function applicationsFor(
  client: CloudClient,
  repository: string,
  rootDirectory: string | null,
): Promise<Application[]> {
  // Every page: the repository cannot be filtered on, and one past the first hundred is still
  // this checkout's.
  const applications = await allOf(
    (page) => fetchApplications(client, page, {}, ['organization', 'environments']),
    'applications',
  )

  return applications.filter(
    (application) =>
      application.repositoryFullName === repository &&
      normalizeRoot(application.rootDirectory ?? undefined) === rootDirectory,
  )
}
