import { Flags } from '@oclif/core'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { CloudClient } from '../api/client.js'
import { oneOf, type Region, type RequestBody } from '../api/requests.js'
import type { components } from '../api/schema.js'
import { CloudCommand } from '../core/cloud-command.js'
import { startDeployment, waitForQueuedDeployment, watchDeployment } from '../core/deployments.js'
import { CloudError } from '../core/errors.js'
import { cloneGitHubRepository } from '../core/git.js'
import { setLocalConfigIn } from '../core/local-config.js'
import {
  attachToEnvironment,
  createDatabaseCluster,
  createSchema,
  DATABASE_WORDS,
  databaseWordFrom,
  type DatabaseWord,
  derivedName,
  inRegion,
  offeredVersion,
} from '../core/provision.js'
import { fetchPresets, pickPreset } from '../core/database-presets.js'
import { fetchDatabaseTypes } from '../core/database-types.js'
import { fetchRegions } from '../core/regions.js'
import { repositoryCreators } from '../core/repository-creators.js'
import { fetchDeployments } from '../core/resolve-deployment.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import { fetchApplications, resolveApplication, type ResolverContext } from '../core/resolvers.js'
import {
  isLaravelKit,
  STARTER_KITS,
  starterKitOptions,
  type StarterKit,
} from '../core/starter-kits.js'
import { ApplicationModel, applicationUrl } from '../models/application.js'
import { deploymentHasFailed } from '../models/deployment.js'
import type { Application, Deployment, Environment } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { link, pairs } from '@laravel/baton/callout'
import { cli } from '@laravel/baton/oclif'

/**
 * From nothing to a running application and a local checkout of it.
 *
 * Cloud does the heavy part: given a starter kit it creates the GitHub repository and starts the
 * first deployment itself. What is left here is a database for the kits that expect one, a second
 * deployment so the application sees it, and the clone.
 */

type CreateBody = RequestBody<'/applications', 'post'>

/** Cloud starts the first deployment a few seconds after answering the create. */
const FIRST_DEPLOYMENT_TRIES = 15
const FIRST_DEPLOYMENT_POLL_MS = 2000

const SITE_READY_MS = 120_000
const SITE_POLL_MS = 2000

const REPOSITORY = /^[\w.-]+\/[\w.-]+$/

export default class New extends CloudCommand {
  static override description = 'Create, deploy and clone a new application from a starter kit'

  static override examples = cli(
    'new',
    'new --starter-kit=laravel-react --repository=acme/store --path=~/Dev/store -n',
  )

  static override flags = {
    'starter-kit': Flags.string({
      description: `Starter kit (${STARTER_KITS.join(', ')})`,
    }),
    repository: Flags.string({
      description: 'New GitHub repository to create (owner/name). Must not exist yet',
    }),
    name: Flags.string({ description: 'Application name. Default: the repository name' }),
    region: Flags.string({
      description: 'Region (see cloud region:list). Default: most-used, or us-east-2',
    }),
    path: Flags.string({
      description: 'Where to clone the repository. Default: ./<repository name>',
    }),
    database: Flags.string({
      description:
        'Database type or alias (postgres, postgres<version>, mysql, none, or a type from `cloud database-cluster:types`). Default: mysql (postgres where MySQL is not offered) for Laravel kits, none otherwise',
    }),
    'database-preset': Flags.string({
      description:
        'Database preset, as Cloud offers it for the type and region (dev, prod, scale). Default: dev, or the first offered',
    }),
    cluster: Flags.string({
      description: 'Dedicated cluster ID to deploy to (see cloud dedicated-cluster:list)',
    }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(New)
    const { ui, client, context } = await this.begin('Create Application from Starter Kit', flags)

    // Ahead of everything, so a run that cannot have the database it named creates nothing at all.
    const database = databaseFrom(flags.database)

    const {
      application,
      word,
      path,
      repository: requested,
    } = await this.createApplication(ui, context, flags, database)

    ui.success(`Application \`${application.name}\` created.`)

    // Re-fetched so the organization and the default environment are on it, which is what the
    // dashboard URL is built from.
    const whole = await resolveApplication(context, application.id, { announce: false })
    const environment = await resolveEnvironment(context, whole.defaultEnvironmentId ?? undefined, {
      application: whole,
      announce: false,
    })

    // Created while Cloud's own first deployment gets going, and attached once it is over.
    const schemaId =
      word === null ? null : await this.provisionDatabase(ui, context, whole, word, flags)

    let outcome = await this.watchFirstDeployment(ui, context, environment)

    if (schemaId !== null) {
      await attachToEnvironment(ui, client, environment.id, { database_schema_id: schemaId })

      ui.info('Deploying again so the application picks up the database.')

      outcome = await this.redeploy(ui, client, environment)
    }

    const { deployment } = outcome
    const succeeded = deployment?.status === 'deployment.succeeded'

    if (deployment !== null && deploymentHasFailed(deployment)) {
      ui.error(`Deployment failed: ${deployment.failureReason ?? 'no reason given'}`)
    }

    if (deployment?.status === 'cancelled') {
      ui.error('The deployment was canceled.')
    }

    const ready = succeeded && this.isInteractive ? await this.siteResponds(ui, environment) : true

    if (!ready) {
      ui.warning(`The site is not responding yet: ${environment.url}`)
    }

    const repository = whole.repositoryFullName ?? application.repositoryFullName ?? requested
    const cloneFailure = await this.clone(ui, whole, repository, path)
    const cloned = cloneFailure === null
    const dashboard = applicationUrl(whole, environment.name)

    const result = {
      application_id: whole.id,
      environment_id: environment.id,
      deployment_id: deployment?.id ?? null,
      deployment_status: deployment?.status ?? null,
      url: environment.url,
      dashboard_url: dashboard,
      repository,
      path: cloned ? path : null,
      // A first deployment that never showed up no longer matters once the redeploy succeeds.
      failure_reason: failureReason(
        succeeded
          ? null
          : (outcome.reason ??
              deployment?.failureReason ??
              (deployment?.status === 'cancelled' ? 'The deployment was canceled.' : null)),
        cloneFailure,
      ),
    }

    const ok = succeeded && cloned

    this.respond(result, ok ? 0 : 1)

    ui.callout(
      ok ? 'Application ready' : 'Application not ready',
      [
        pairs({
          URL: link(environment.url),
          Dashboard: link(dashboard),
          // `new` only creates repositories on GitHub, and the API sends just `owner/name`.
          Repository: link(`https://github.com/${repository}`),
          ...(cloned ? { Local: tildePath(path) } : {}),
        }),
      ],
      { type: ok ? 'success' : 'error', info: whole.id },
    )

    if (!ok) {
      this.exit(1)
    }
  }

  protected async createApplication(
    ui: Ui,
    context: ResolverContext,
    flags: Record<string, unknown>,
    database: DatabaseChoice,
  ): Promise<{
    application: Application
    word: DatabaseWord | null
    path: string
    repository: string
  }> {
    const form = this.form(ui, { flags })

    return form.submit(async () => {
      const kit = await form.field<StarterKit>('starter_kit', {
        flag: 'starter-kit',
        parse: starterKitFrom,
        prompt: async (current) =>
          starterKitFrom(
            await ui.select({
              label: 'Starter kit',
              options: starterKitOptions(),
              defaultValue: current ?? 'laravel',
              searchable: true,
            }),
          ),
        fallback: () => {
          throw new CloudError(
            `A starter kit is required. Pass --starter-kit with one of: ${STARTER_KITS.join(', ')}.`,
            { code: 'invalid_usage' },
          )
        },
      })

      const repository = await form.field<string>('repository', {
        parse: repositoryFrom,
        prompt: async (current) => {
          const owners = await ui.spin('Finding GitHub accounts...', () =>
            repositoryOwners(context.client),
          )

          return ui.autocomplete({
            label: 'New GitHub repository',
            placeholder: 'owner/name',
            // The owner already first in the suggestions, with the cursor after the slash.
            defaultValue: current ?? (owners[0] === undefined ? '' : `${owners[0]}/`),
            options: (typed) => ownerSuggestions(owners, typed),
            hint: 'Cloud creates this private repository, so it must not exist yet.',
            required: true,
            validate: (value) => (REPOSITORY.test(value) ? undefined : 'Use the form owner/name.'),
          })
        },
      })

      const repositoryName = repository.split('/').at(-1) ?? repository

      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Application name',
            defaultValue: current ?? repositoryName,
            required: true,
          }),
        fallback: () => repositoryName,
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

      const path = absolutePath(
        await form.field<string>('path', {
          prompt: (current) =>
            ui.text({
              label: 'Clone to',
              defaultValue: current ?? tildePath(join(process.cwd(), repositoryName)),
              required: true,
              validate: (value) =>
                pathIsUsable(absolutePath(value))
                  ? undefined
                  : 'That directory already exists and is not empty.',
            }),
          fallback: () => join(process.cwd(), repositoryName),
        }),
      )

      // Checked before creating anything, so a bad path cannot leave behind an application and a
      // repository with nowhere to put them.
      if (!pathIsUsable(path)) {
        throw new CloudError(
          `Could not clone into \`${path}\`: the directory already exists and is not empty.`,
          { code: 'invalid_usage' },
        )
      }

      // The default database for the kits that expect one, unless one was named or refused.
      const wanted =
        database === 'none'
          ? null
          : (database ?? (isLaravelKit(kit) ? databaseWordFrom(undefined) : null))

      const word =
        wanted === null
          ? null
          : await this.checkDatabase(ui, context, wanted, region, flags['database-preset'])

      const clusterId = form.declare('cluster_id', { flag: 'cluster' })

      const application = await ui.spin('Creating application and repository...', () =>
        create(context.client, {
          name,
          repository,
          region: region as CreateBody['region'],
          source_control_provider_type: 'github',
          starter_kit: kit,
          ...(clusterId === undefined || clusterId === '' ? {} : { cluster_id: clusterId }),
        }),
      )

      return { application, word, path, repository }
    })
  }

  /**
   * Refuses a database Cloud would turn down, while that still costs nothing: once the application
   * exists so does its repository, and a second run can't reuse the name. Returns the word settled
   * for the region.
   */
  protected async checkDatabase(
    ui: Ui,
    context: ResolverContext,
    wanted: DatabaseWord,
    region: string,
    preset: unknown,
  ): Promise<DatabaseWord> {
    const types = await ui.spin('Fetching database types...', () => fetchDatabaseTypes(context))
    const word = inRegion(types, wanted, region)

    offeredVersion(types, word)

    if (typeof preset !== 'string') {
      return word
    }

    const offered = await ui.spin('Fetching database presets...', () =>
      fetchPresets(context, word.type as components['schemas']['DatabaseType'], region as Region),
    )

    pickPreset(offered, preset, { type: word.type, region })

    return word
  }

  /** Whichever region the organization already uses most, since a new application belongs beside the others. */
  protected async defaultRegion(context: ResolverContext): Promise<string> {
    const { defaultRegion } = await import('../core/default-region.js')

    return defaultRegion(context)
  }

  protected async provisionDatabase(
    ui: Ui,
    context: ResolverContext,
    application: Application,
    word: DatabaseWord,
    flags: Record<string, unknown>,
  ): Promise<string> {
    const cluster = await ui.spin('Creating database cluster...', () =>
      createDatabaseCluster(context, {
        type: word.type,
        major: word.major,
        preset: typeof flags['database-preset'] === 'string' ? flags['database-preset'] : undefined,
        name: derivedName(application.name, 'database'),
        region: application.region,
      }),
    )

    const schema = await ui.spin('Creating database...', () =>
      createSchema(context.client, cluster.id, derivedName(application.name, 'main')),
    )

    return schema.id
  }

  /** Cloud starts this one itself, and it can take a few seconds to show up after the create. */
  protected async watchFirstDeployment(
    ui: Ui,
    context: ResolverContext,
    environment: Environment,
  ): Promise<Outcome> {
    const first = await ui.spin('Waiting for the first deployment to start...', async () => {
      for (let attempt = 1; attempt <= FIRST_DEPLOYMENT_TRIES; attempt += 1) {
        // The first page on purpose: the newest deployment is all this is looking for.
        const [found] = (await fetchDeployments(context, environment.id)).items

        if (found !== undefined || attempt === FIRST_DEPLOYMENT_TRIES) {
          return found ?? null
        }

        await sleep(FIRST_DEPLOYMENT_POLL_MS)
      }

      return null
    })

    if (first === null) {
      ui.warning('Laravel Cloud did not start a deployment. Run `cloud deploy` from the clone.')

      return { deployment: null, reason: 'Laravel Cloud did not start a deployment.' }
    }

    return { deployment: await watchDeployment(ui, context.client, first), reason: null }
  }

  protected async redeploy(
    ui: Ui,
    client: CloudClient,
    environment: Environment,
  ): Promise<Outcome> {
    const start = await ui.spin('Starting deployment...', () =>
      startDeployment(client, environment.id),
    )

    if (!start.queued) {
      return { deployment: await watchDeployment(ui, client, start.deployment), reason: null }
    }

    const started = await waitForQueuedDeployment(ui, client, start.id)

    if (typeof started === 'string') {
      ui.error(`Could not start the deployment: ${started}.`)

      return { deployment: null, reason: started }
    }

    return { deployment: await watchDeployment(ui, client, started), reason: null }
  }

  /**
   * A 404 means the domain is not routing to the application yet. Any other status is a running
   * application answering, a 401 or 403 from one that keeps its root behind a login included.
   *
   * Only for a person, who is about to be handed the URL. A JSON run has nothing to report about
   * it and should not sit for two minutes saying nothing.
   */
  protected siteResponds(ui: Ui, environment: Environment): Promise<boolean> {
    return ui.spin('Waiting for the site to respond...', async () => {
      const deadline = Date.now() + SITE_READY_MS

      while (Date.now() < deadline) {
        try {
          const response = await fetch(environment.url, { signal: AbortSignal.timeout(5000) })

          if (response.status !== 404) {
            return response.status < 500
          }
        } catch {
          // The domain is not resolving yet.
        }

        await sleep(SITE_POLL_MS)
      }

      return false
    })
  }

  protected async clone(
    ui: Ui,
    application: Application,
    repository: string,
    path: string,
  ): Promise<string | null> {
    const result = await ui.spin(`Cloning \`${repository}\`...`, () =>
      cloneGitHubRepository(repository, path),
    )

    if (!result.ok) {
      ui.error(`Could not clone \`${repository}\`: ${result.stderr}`)

      // Without backticks: this is the payload's copy, and nobody sees the line above on a JSON run.
      return `Could not clone ${repository}: ${result.stderr}`
    }

    setLocalConfigIn(path, {
      organization_id: application.organizationId,
      application_id: application.id,
    })

    return null
  }
}

type Outcome = { deployment: Deployment | null; reason: string | null }

/** Both, when both went wrong: either alone would hide the other from a JSON run. */
const failureReason = (deployment: string | null, clone: string | null): string | null =>
  [deployment, clone].filter((reason) => reason !== null).join(' ') || null

type DatabaseChoice = 'none' | DatabaseWord | undefined

/** `none`, a database word, or nothing said; refused by name when it is none of them. */
function databaseFrom(flag: string | undefined): DatabaseChoice {
  if (flag === undefined || flag === '') {
    return undefined
  }

  if (flag.toLowerCase() === 'none') {
    return 'none'
  }

  const word = databaseWordFrom(flag)

  if (word === null) {
    throw new CloudError(
      `Unknown --database value "${flag}". Use one of: none, ${DATABASE_WORDS.join(', ')}.`,
      { code: 'invalid_usage' },
    )
  }

  return word
}

function starterKitFrom(value: string): StarterKit {
  const kit = oneOf(STARTER_KITS, value)

  if (kit === undefined) {
    throw new CloudError(
      `Unknown starter kit [${value}]. Use one of: ${STARTER_KITS.join(', ')}.`,
      { code: 'invalid_usage' },
    )
  }

  return kit
}

function repositoryFrom(value: string): string {
  if (!REPOSITORY.test(value)) {
    throw new CloudError(`Name the repository as owner/name, not [${value}].`, {
      code: 'invalid_usage',
    })
  }

  return value
}

/**
 * Owners of repositories the organization already deploys come first, most used first, because
 * Cloud's GitHub App is known to be installed for them. The GitHub CLI fills in the rest.
 */
async function repositoryOwners(client: CloudClient): Promise<string[]> {
  // The first page on purpose: these are suggestions, and the owners that matter recur.
  const { items } = await fetchApplications(client, 1, {}, [])
  const counts = new Map<string, number>()

  for (const application of items) {
    const owner = application.repositoryFullName?.split('/')[0]

    if (owner !== undefined && owner !== '') {
      counts.set(owner, (counts.get(owner) ?? 0) + 1)
    }
  }

  const fromCloud = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([owner]) => owner)

  const github = (await repositoryCreators()).find((creator) => creator.provider === 'github')

  return [...new Set([...fromCloud, ...(github === undefined ? [] : await github.owners())])]
}

function ownerSuggestions(owners: readonly string[], typed: string): string[] {
  const name = typed.includes('/') ? typed.slice(typed.indexOf('/') + 1) : ''

  return owners
    .map((owner) => `${owner}/${name}`)
    .filter((option) => option.toLowerCase().startsWith(typed.toLowerCase()))
}

async function create(client: CloudClient, body: CreateBody): Promise<Application> {
  const { data } = await client.POST('/applications', { body })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created application.')
  }

  return ApplicationModel.fromResource(data.data, data.included)
}

/** A full path is easier to correct than `./name`, and `~` keeps it short. */
function tildePath(path: string): string {
  const home = homedir().replace(/\/+$/, '')

  if (home === '' || (path !== home && !path.startsWith(`${home}/`))) {
    return path
  }

  return `~${path.slice(home.length)}`
}

function absolutePath(path: string): string {
  const expanded = path === '~' || path.startsWith('~/') ? homedir() + path.slice(1) : path

  return isAbsolute(expanded) ? resolve(expanded) : resolve(process.cwd(), expanded)
}

function pathIsUsable(path: string): boolean {
  if (!existsSync(path)) {
    return true
  }

  return statSync(path).isDirectory() && readdirSync(path).length === 0
}
