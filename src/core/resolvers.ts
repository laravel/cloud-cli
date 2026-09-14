import type { CloudClient } from '../api/client.js'
import { ApplicationModel } from '../models/application.js'
import type { Application } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { CloudError } from './errors.js'
import { ID_PREFIX } from './id-prefixes.js'
import { localApplicationId } from './local-config.js'

/**
 * Turning what someone typed — or did not type — into a resource. Port of `app/Resolvers`.
 *
 * The cascade is the point, and the order is deliberate: an explicit argument, then the project's
 * own `.cloud/config.json`, then the application this git remote belongs to, then a list to pick
 * from. Every command that takes a resource goes through this, so they all behave the same way
 * when you give them nothing.
 */

export type ResolverContext = {
  client: CloudClient
  ui: Ui
  interactive: boolean
}

/** The relationships the endpoint knows how to side-load. */
type ApplicationInclude = 'organization' | 'environments' | 'defaultEnvironment'

const DEFAULT_INCLUDES: readonly ApplicationInclude[] = [
  'organization',
  'environments',
  'defaultEnvironment',
]

/**
 * Only fetch by id when it looks like an id. Asking the API for `laradex` is a guaranteed 404 —
 * and the PHP would swallow it, which is why a name lookup has to be a list either way.
 */
const looksLikeId = (identifier: string): boolean => identifier.startsWith(ID_PREFIX.application)

export async function resolveApplication(
  context: ResolverContext,
  identifier?: string,
  /** A re-fetch after a write has been announced once already; do not say it twice. */
  options: { announce?: boolean } = {},
): Promise<Application> {
  const given = identifier ?? (await localApplicationId()) ?? undefined

  const resolved =
    (given === undefined ? null : await fromIdentifier(context, given)) ??
    (await fromRepository(context)) ??
    (await fromList(context))

  if (resolved === null) {
    throw new CloudError(
      `Unable to resolve application: ${identifier ?? 'Provide a valid application ID or name.'}. Run \`cloud application:list --json\` to see available applications.`,
      { code: 'resource_not_found' },
    )
  }

  if (resolved.announced || options.announce === false) {
    return resolved.application
  }

  context.ui.answered('Application', resolved.application.name, resolved.application.id)

  return resolved.application
}

/** A pick from a list has already shown itself, so it is not announced a second time. */
type Resolved = { application: Application; announced: boolean }

async function fromIdentifier(
  context: ResolverContext,
  identifier: string,
): Promise<Resolved | null> {
  if (looksLikeId(identifier)) {
    const application = await context.ui.spin('Fetching application...', () =>
      fetchOne(context.client, identifier),
    )

    if (application !== null) {
      return { application, announced: false }
    }
  }

  const wanted = identifier.toLowerCase()

  const match = (await fetchAll(context)).find(
    (application) =>
      application.id.toLowerCase() === wanted ||
      application.name.toLowerCase() === wanted ||
      application.slug.toLowerCase() === wanted,
  )

  return match === undefined ? null : { application: match, announced: false }
}

/** The application this checkout belongs to. Several may share a repository, so ask which. */
async function fromRepository(context: ResolverContext): Promise<Resolved | null> {
  const { remoteRepo } = await import('./git.js')
  const repository = await remoteRepo().catch(() => '')

  if (repository === '') {
    return null
  }

  const matches = (await fetchAll(context)).filter(
    (application) => application.repositoryFullName === repository,
  )

  return pick(context, matches, 'Multiple applications found. Provide an application ID or name.')
}

async function fromList(context: ResolverContext): Promise<Resolved | null> {
  const applications = await fetchAll(context)

  return pick(
    context,
    applications,
    'Multiple applications found. Provide an application ID or name.',
  )
}

function pick(
  context: ResolverContext,
  applications: readonly Application[],
  whenSeveral: string,
): Promise<Resolved | null> | Resolved | null {
  if (applications.length === 0) {
    return null
  }

  const [sole] = applications

  if (applications.length === 1 && sole !== undefined) {
    return { application: sole, announced: false }
  }

  if (!context.interactive) {
    throw new CloudError(whenSeveral, { code: 'resource_not_found' })
  }

  return context.ui
    .select({
      label: 'Application',
      options: applications.map((application) => ({
        value: application.id,
        label: application.name,
      })),
      info: (option) => option?.value,
      searchable: true,
    })
    .then((chosen) => {
      const application = applications.find((candidate) => candidate.id === chosen)

      return application === undefined ? null : { application, announced: true }
    })
}

let listed: Application[] | undefined

/** Memoised per process: resolving an application and then its environment lists twice otherwise. */
async function fetchAll(context: ResolverContext): Promise<Application[]> {
  if (listed !== undefined) {
    return listed
  }

  listed = await context.ui.spin('Fetching applications...', async () => {
    const { data } = await context.client.GET('/applications', {
      params: { query: { include: [...DEFAULT_INCLUDES] } },
    })

    return (data?.data ?? []).map((resource) =>
      ApplicationModel.fromResource(resource, data?.included),
    )
  })

  return listed
}

async function fetchOne(client: CloudClient, id: string): Promise<Application | null> {
  const { CloudApiError } = await import('../api/errors.js')

  try {
    const { data } = await client.GET('/applications/{application}', {
      params: { path: { application: id }, query: { include: [...DEFAULT_INCLUDES] } },
    })

    return data === undefined ? null : ApplicationModel.fromResource(data.data, data.included)
  } catch (error) {
    // Null only for a 404. Anything else is a real failure and belongs to the caller — the PHP
    // catches every throwable here and so reports an expired token as "not found".
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}

/** Caches, secrets and clusters belong to the organisation, so the lists name it up front. */
export async function announceOrganization(context: ResolverContext): Promise<void> {
  const { OrganizationModel } = await import('../models/organization.js')
  const { data } = await context.client.GET('/meta/organization')

  if (data !== undefined) {
    context.ui.answered('Organization', OrganizationModel.fromResource(data.data).name)
  }
}
