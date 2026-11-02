import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { DomainModel } from '../models/domain.js'
import type { Domain, Environment } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveEnvironment } from './resolve-environment.js'
import type { ResolverContext } from './resolvers.js'
import { resolver } from './resolve.js'
import { domainStatus, isPrimaryDomain } from '../models/domain.js'
import { memoize } from './memoize.js'

export type DomainFilters = {
  name?: string | undefined
  hostnameStatus?: string | undefined
  sslStatus?: string | undefined
  originStatus?: string | undefined
}

export const fetchDomains = async (
  context: ResolverContext,
  environmentId: string,
  page = 1,
  filters: DomainFilters = {},
): Promise<Page<Domain>> => {
  const { data } = await context.client.GET('/environments/{environment}/domains', {
    params: {
      path: { environment: environmentId },
      query: {
        include: ['environment'],
        ...pageQuery(page),
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.hostnameStatus === undefined
          ? {}
          : { 'filter[hostname_status]': filters.hostnameStatus }),
        ...(filters.sslStatus === undefined ? {} : { 'filter[ssl_status]': filters.sslStatus }),
        ...(filters.originStatus === undefined
          ? {}
          : { 'filter[origin_status]': filters.originStatus }),
      },
    },
  })

  return toPage(data, (resource) => DomainModel.fromResource(resource))
}

const fetchOne = (context: ResolverContext, id: string): Promise<Domain | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/domains/{domain}', {
      params: { path: { domain: id }, query: { include: ['environment'] } },
    })

    return data === undefined ? null : DomainModel.fromResource(data.data)
  })

/** How a domain reads in a table — the list command and the picker share it. */
export const DOMAIN_COLUMNS = {
  headers: ['ID', 'Name', 'Status', 'Primary'],
  row: (domain: Domain) => [
    domain.id,
    domain.name,
    domainStatus(domain),
    isPrimaryDomain(domain) ? 'Yes' : 'No',
  ],
}

/** Scoped to an environment, so the list it offers is that environment's. */
export function resolveDomain(
  context: ResolverContext,
  identifier?: string,
  options: {
    environment?: Environment | string | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<Domain> {
  const scope = memoize(async (): Promise<typeof options.environment & object> =>
    typeof options.environment === 'object' && options.environment !== null
      ? options.environment
      : resolveEnvironment(context, options.environment),
  )

  return resolver<Domain>({
    label: 'Domain',
    listCommand: 'domain:list',
    isId: (candidate) => candidate.startsWith(ID_PREFIX.domain),
    id: (domain) => domain.id,
    name: (domain) => domain.name,
    fetchOne,
    scope,
    fetchPage: async (inner, page, name) => fetchDomains(inner, (await scope()).id, page, { name }),
    filtersByName: true,
    columns: DOMAIN_COLUMNS,
  })(context, identifier, { announce: options.announce })
}
