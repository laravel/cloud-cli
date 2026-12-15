import { CliError, type Page, feedFor, listing, type Listing } from '@laravel/baton/core'
import { nullIfNotFound } from '../api/errors.js'
import type { CloudClient } from '../api/client.js'
import { pageQuery, toPage } from '../api/pages.js'
import { ApplicationModel } from '../models/application.js'
import type { Application } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { CloudError } from './errors.js'
import { ID_PREFIX } from './id-prefixes.js'
import { localApplicationId } from './local-config.js'
import { cloud } from './laravel-cli.js'

/**
 * Turning what someone typed — or did not type — into a resource.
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
 * Only fetch by id when it looks like an id. Asking the API for `laradex` is a guaranteed 404, so
 * a name lookup has to go through the list either way.
 */
const looksLikeId = (identifier: string): boolean => identifier.startsWith(ID_PREFIX.application)

export async function resolveApplication(
  context: ResolverContext,
  identifier?: string,
  options: {
    /** A re-fetch after a write has been announced once already; do not say it twice. */
    announce?: boolean
  } = {},
): Promise<Application> {
  const application = await findApplicationOrNull(context, identifier, options)

  if (application === null) {
    throw applicationNotFound(identifier)
  }

  return application
}

const applicationNotFound = (identifier?: string): CloudError =>
  new CloudError(
    `Unable to resolve application: ${identifier ?? 'Provide a valid application ID or name.'}. Run \`${cloud()} application:list --json\` to see available applications.`,
    { code: 'resource_not_found' },
  )

/**
 * The same cascade, answering null where `resolveApplication` would fail.
 *
 * `deploy` is the only caller and it needs the difference: a repository with no application yet is
 * not a mistake to report, it is the thing `ship` exists for. Only the ending differs — the
 * picker still runs, so an organization with other applications is still offered them.
 */
export async function findApplicationOrNull(
  context: ResolverContext,
  identifier?: string,
  options: { announce?: boolean } = {},
): Promise<Application | null> {
  const given = identifier ?? (await localApplicationId()) ?? undefined

  // A name that matches nothing is a typo, not a request to pick: falling through to the
  // repository or a one-item list would act on an application nobody named.
  const resolved =
    given === undefined
      ? await emptyIsNull(
          async () =>
            (await fromRepository(context)) ??
            (await fromList(context, options.announce !== false)),
        )
      : await emptyIsNull(() => fromIdentifier(context, given))

  if (resolved === null && given !== undefined) {
    throw applicationNotFound(given)
  }

  if (resolved === null) {
    return null
  }

  if (resolved.announced || options.announce === false) {
    return resolved.application
  }

  context.ui.value('Application', resolved.application.name, resolved.application.id)

  return resolved.application
}

/**
 * An organization with no applications at all is the one case the empty-list rule gets wrong here.
 *
 * `fromList` throws `No applications found.` rather than returning null, which is right for
 * `application:get` — there is nothing to name. For `deploy` it is the whole point: an account
 * with nothing in it is exactly what `ship` is for. The pair of `resource_not_found` and the
 * warning tone is only ever the empty list, so that is what is caught.
 */
async function emptyIsNull(work: () => Promise<Resolved | null>): Promise<Resolved | null> {
  try {
    return await work()
  } catch (error) {
    if (
      error instanceof CliError &&
      error.code === 'resource_not_found' &&
      error.tone === 'warning'
    ) {
      return null
    }

    throw error
  }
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

  const matches = (application: Application): boolean =>
    application.id.toLowerCase() === wanted ||
    application.name.toLowerCase() === wanted ||
    application.slug.toLowerCase() === wanted

  // By name, then by slug: the API filters on either but not on both at once. Each is a partial
  // match, so the exact one is still picked out of what comes back.
  const match = await context.ui.spin('Fetching applications...', async () => {
    for (const filter of ['name', 'slug'] as const) {
      const found = await listing(
        (page) => fetchApplications(context.client, page, { [filter]: identifier }),
        { noun: 'applications', hint: 'Provide an application ID.' },
      ).find(matches)

      if (found !== undefined) {
        return found
      }
    }

    return undefined
  })

  return match === undefined ? null : { application: match, announced: false }
}

/** The application this checkout belongs to. Several may share a repository, so ask which. */
async function fromRepository(context: ResolverContext): Promise<Resolved | null> {
  const { remoteRepo } = await import('./git.js')
  const repository = await remoteRepo().catch(() => '')

  if (repository === '') {
    return null
  }

  // Every page: there is no filter on the repository, and more than one application can share one,
  // so stopping at the first match would skip the question of which.
  const applications = everyApplication(context)

  const matches = (
    await context.ui.spin('Fetching applications...', () => applications.all())
  ).filter((application) => application.repositoryFullName === repository)

  // No match is not "no applications" — it is a checkout that happens not to be one, which is
  // most of them. Returning null hands the question on to the full list, where it belongs; giving
  // the empty array to `pick` made every command run outside a Cloud repository fail outright.
  if (matches.length === 0) {
    return null
  }

  return pick(context, matches, 'Multiple applications found. Provide an application ID or name.')
}

async function fromList(context: ResolverContext, announce: boolean): Promise<Resolved | null> {
  const applications = everyApplication(context)

  // Already walked, when a git remote was looked up first.
  if (applications.items.length === 0 && !applications.done) {
    await context.ui.spin('Fetching applications...', () => applications.more())
  }

  return pick(
    context,
    applications,
    'Multiple applications found. Provide an application ID or name.',
    announce,
  )
}

async function pick(
  context: ResolverContext,
  source: Listing<Application> | readonly Application[],
  whenSeveral: string,
  announce = true,
): Promise<Resolved | null> {
  const applications = 'items' in source ? source.items : source
  const done = 'items' in source ? source.done : true

  // Nothing to choose between, and nothing to have named. See `resolve.ts`.
  if (applications.length === 0) {
    throw new CloudError('No applications found.', {
      code: 'resource_not_found',
      tone: 'warning',
    })
  }

  const [sole] = applications

  if (applications.length === 1 && done && sole !== undefined) {
    return { application: sole, announced: false }
  }

  if (!context.interactive) {
    throw new CloudError(whenSeveral, { code: 'resource_not_found' })
  }

  const application = await context.ui.dataTable({
    title: 'Application',
    items: applications,
    columns: APPLICATION_COLUMNS,
    describe: (application) => ({
      value: application.name,
      info: application.id,
      title: 'Application',
    }),
    feed:
      'items' in source
        ? feedFor(
            source,
            async (query) => (await fetchApplications(context.client, 1, { name: query })).items,
          )
        : undefined,
    announce,
  })

  return application === null ? null : { application, announced: true }
}

let listed: Listing<Application> | undefined

/**
 * Memoized per process: resolving an application and then its environment would list twice
 * otherwise, and a git remote that matched nothing has already walked every page the picker needs.
 */
const everyApplication = (context: ResolverContext): Listing<Application> =>
  (listed ??= listing((page) => fetchApplications(context.client, page), {
    noun: 'applications',
    hint: `Provide an application ID, or run \`${cloud()} repo:config\` to save one.`,
  }))

export async function fetchApplications(
  client: CloudClient,
  page = 1,
  filters: {
    name?: string | undefined
    slug?: string | undefined
    region?: string | undefined
  } = {},
  include: readonly ApplicationInclude[] = DEFAULT_INCLUDES,
): Promise<Page<Application>> {
  const { data } = await client.GET('/applications', {
    params: {
      query: {
        ...(include.length === 0 ? {} : { include: [...include] }),
        ...pageQuery(page),
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.slug === undefined ? {} : { 'filter[slug]': filters.slug }),
        ...(filters.region === undefined ? {} : { 'filter[region]': filters.region }),
      },
    },
  })

  return toPage(data, (resource) => ApplicationModel.fromResource(resource, data?.included))
}

async function fetchOne(client: CloudClient, id: string): Promise<Application | null> {
  // Null only for a 404 — see `nullIfNotFound`. Anything else is a real failure and belongs to the
  // caller: catching everything here would report an expired token as "not found".
  return nullIfNotFound(async () => {
    const { data } = await client.GET('/applications/{application}', {
      params: { path: { application: id }, query: { include: [...DEFAULT_INCLUDES] } },
    })

    return data === undefined ? null : ApplicationModel.fromResource(data.data, data.included)
  })
}

/**
 * What an application looks like in a table, defined once: `application:list` draws it, and so
 * does the picker `application:get` opens when it has nothing to go on. Picking an application
 * should not depend on which command asked.
 *
 * The id is prepended by the caller, since it is the first column everywhere and the one the
 * collapsed box trails.
 */
export const APPLICATION_COLUMNS = {
  headers: ['ID', 'Name', 'Region', 'Repository'] as const,
  row: (application: Application) =>
    [
      application.id,
      application.name,
      application.region,
      application.repositoryFullName ?? '—',
    ] as const,
}

/** Caches, secrets and clusters belong to the organization, so the lists name it up front. */
export async function announceOrganization(context: ResolverContext): Promise<void> {
  const { announcedOrganization } = await import('./token.js')

  // Resolving the token already said it, and said it for a reason — a choice was made between
  // several organizations. Saying it twice is what this used to do, along with a second request
  // for a name already in hand.
  if (announcedOrganization() !== undefined) {
    return
  }

  const { OrganizationModel } = await import('../models/organization.js')

  // Under a spinner like everything that costs a request: it sits between the intro and the
  // table, where a bare wait reads as the command having stalled.
  const { data } = await context.ui.spin('Fetching organization...', () =>
    context.client.GET('/meta/organization'),
  )

  if (data !== undefined) {
    context.ui.value('Organization', OrganizationModel.fromResource(data.data).name)
  }
}
