import { type Page, allOf } from '@laravel/nib/core'
import { nullIfNotFound } from '../api/errors.js'
import { pageQuery, toPage } from '../api/pages.js'
import { EnvironmentModel } from '../models/environment.js'
import type { Application, Environment } from '../models/types.js'
import { CloudError } from './errors.js'
import { memoize } from './memoize.js'
import { ID_PREFIX } from './id-prefixes.js'
import { localConfigPath, localEnvironmentId } from './local-config.js'
import type { ResolverContext } from './resolvers.js'
import { resolveApplication } from './resolvers.js'

/**
 * An environment belongs to an application, so resolving one may resolve the other first.
 *
 * argument → `.cloud/config.json` → the environment tracking this git branch → one to pick from.
 * Only the last two are fallbacks; a named environment that can't be found is an error.
 * The branch step is the reason this is worth having: inside a checkout on `staging`, commands
 * land on the staging environment without being told.
 */

type EnvironmentInclude =
  | 'application'
  | 'branch'
  | 'cache'
  | 'currentDeployment'
  | 'database'
  | 'instances'
  | 'primaryDomain'
  | 'websocketApplication'

/**
 * Every relationship the environment model reads that costs one object to fetch.
 *
 * A relationship the request does not name is absent from the response entirely — not empty, not
 * null, simply not there — so an id the model declares and never asks for is permanently null.
 * With `application` alone, `environment:get` reported "Instances: 0" for every environment, and
 * `environment:update` read `cacheId`, `databaseSchemaId` and `websocketApplicationId` as null, so
 * it believed nothing was ever attached: the change report said so, and detaching — which is what
 * the empty option means — was never offered.
 *
 * `deployments` and `secrets` are includable and deliberately left out: they are unbounded lists
 * that every command resolving an environment would then pay for, and the two commands that need
 * them fetch them directly. `domains` is not includable at all, so `domainIds` stays empty.
 */
const INCLUDES: readonly EnvironmentInclude[] = [
  'application',
  'branch',
  'cache',
  'currentDeployment',
  'database',
  'instances',
  'primaryDomain',
  'websocketApplication',
]

/** Whether it had to be fetched whole, and whether picking it already announced it. */
type Found = { environment: Environment; announced: boolean; whole: boolean }

export async function resolveEnvironment(
  context: ResolverContext,
  identifier?: string,
  options: { application?: Application | string | undefined; announce?: boolean } = {},
): Promise<Environment> {
  // Resolved only when something actually needs it: given an `env-` id, the application is never
  // looked up at all, and so never announced.
  const application = memoize(() => applicationFor(context, options.application))
  const configured = identifier === undefined ? await localEnvironmentId() : null
  const given = identifier ?? configured ?? undefined

  // Something named that can't be found is an error, never a cue to fall back: the branch or a
  // pick would land the command on an environment nobody asked for.
  const found =
    given === undefined
      ? ((await fromBranch(context, application)) ??
        (await fromList(context, application, options.announce !== false)))
      : await fromIdentifier(context, application, given)

  if (found === null) {
    throw new CloudError(
      `${await unresolvedMessage(identifier, configured)} Run \`cloud environment:list --json\` to see available environments.`,
      { code: 'resource_not_found' },
    )
  }

  // What an application carries is a summary, and a caller may want the relationships, so
  // anything picked from that list is fetched again in full — under a spinner, because it lands
  // between the picker collapsing and whatever the command draws next.
  const environment = found.whole
    ? found.environment
    : ((await context.ui.spin('Fetching environment...', () =>
        fetchEnvironment(context, found.environment.id),
      )) ?? found.environment)

  // The picker collapses into the same box on submit, so `announced` covers both paths and
  // `announce: false` silences whichever one was taken.
  if (!found.announced && options.announce !== false) {
    context.ui.value('Environment', environment.name, environment.id)
  }

  return environment
}

type Lazy<T> = () => Promise<T>

const applicationFor = (
  context: ResolverContext,
  application: Application | string | undefined,
): Promise<Application> =>
  typeof application === 'object' && application !== null
    ? Promise.resolve(application)
    : resolveApplication(context, application)

async function fromIdentifier(
  context: ResolverContext,
  application: Lazy<Application>,
  identifier: string,
): Promise<Found | null> {
  if (identifier.startsWith(ID_PREFIX.environment)) {
    const environment = await context.ui.spin('Fetching environment...', () =>
      fetchEnvironment(context, identifier),
    )

    if (environment !== null) {
      return { environment, announced: false, whole: true }
    }
  }

  const wanted = identifier.toLowerCase()

  const match = (await application()).environments.find(
    (environment) =>
      environment.id.toLowerCase() === wanted || environment.name.toLowerCase() === wanted,
  )

  return match === undefined ? null : { environment: match, announced: false, whole: false }
}

async function unresolvedMessage(
  identifier: string | undefined,
  configured: string | null,
): Promise<string> {
  if (identifier !== undefined) {
    return `Unable to resolve environment: \`${identifier}\`.`
  }

  if (configured !== null) {
    return `Unable to resolve environment \`${configured}\` from \`${await localConfigPath()}\`.`
  }

  return 'Unable to resolve environment. Provide a valid environment ID or name.'
}

/** The environment tracking the branch this checkout is on. */
async function fromBranch(
  context: ResolverContext,
  lazy: Lazy<Application>,
): Promise<Found | null> {
  const { currentBranch } = await import('./git.js')
  const branch = await currentBranch().catch(() => null)

  if (branch === null) {
    return null
  }

  const application = await lazy()

  // The application's own list carries no branch, so it can never match; only a list that
  // includes it can.
  const environments = await context.ui.spin('Fetching environments...', () =>
    allOf((page) => fetchWithBranches(context, application.id, page), 'environments'),
  )

  const matches = environments.filter((environment) => environment.branch === branch)
  const [sole] = matches

  if (matches.length <= 1) {
    return sole === undefined ? null : { environment: sole, announced: false, whole: false }
  }

  if (!context.interactive) {
    throw new CloudError(
      `More than one environment deploys the \`${branch}\` branch. Provide an environment ID or name.`,
      { code: 'resource_not_found' },
    )
  }

  const chosen = await context.ui.select({
    label: 'Environment',
    options: matches.map((environment) => ({ value: environment.id, label: environment.name })),
    info: (option) => option?.value,
    hint: `More than one environment deploys the ${branch} branch.`,
  })

  const environment = matches.find((candidate) => candidate.id === chosen)

  return environment === undefined ? null : { environment, announced: true, whole: false }
}

async function fetchWithBranches(
  context: ResolverContext,
  application: string,
  page: number,
): Promise<Page<Environment>> {
  const { data } = await context.client.GET('/applications/{application}/environments', {
    params: { path: { application }, query: { include: ['branch'], ...pageQuery(page) } },
  })

  return toPage(data, (resource) => EnvironmentModel.fromResource(resource, data?.included))
}

async function fromList(
  context: ResolverContext,
  lazy: Lazy<Application>,
  announce: boolean,
): Promise<Found | null> {
  const application = await lazy()
  const environments = application.environments
  const [sole] = environments

  // Nothing to choose between, and nothing to have named. See `resolve.ts`.
  if (environments.length === 0) {
    throw new CloudError('No environments found.', {
      code: 'resource_not_found',
      tone: 'warning',
    })
  }

  if (environments.length === 1 && sole !== undefined) {
    return { environment: sole, announced: false, whole: false }
  }

  if (!context.interactive) {
    throw new CloudError('Multiple environments found. Provide an environment ID or name.', {
      code: 'resource_not_found',
    })
  }

  return context.ui
    .select({
      label: 'Environment',
      options: environments.map((environment) => ({
        value: environment.id,
        label: environment.name,
      })),
      defaultValue: application.defaultEnvironmentId ?? '',
      info: (option) => option?.value,
      announce,
    })
    .then((chosen) => {
      const environment = environments.find((candidate) => candidate.id === chosen)

      return environment === undefined ? null : { environment, announced: true, whole: false }
    })
}

export async function fetchEnvironment(
  context: ResolverContext,
  id: string,
): Promise<Environment | null> {
  return nullIfNotFound(async () => {
    const { data } = await context.client.GET('/environments/{environment}', {
      params: { path: { environment: id }, query: { include: [...INCLUDES] } },
    })

    return data === undefined ? null : EnvironmentModel.fromResource(data.data, data.included)
  })
}
