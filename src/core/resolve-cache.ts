import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { CacheModel } from '../models/cache.js'
import type { Cache } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export type CacheFilters = {
  type?: string | undefined
  region?: string | undefined
  status?: string | undefined
}

export const fetchCaches = async (
  context: ResolverContext,
  page = 1,
  filters: CacheFilters = {},
): Promise<Page<Cache>> => {
  const { data } = await context.client.GET('/caches', {
    params: {
      query: {
        include: ['environments'],
        ...(filters.type === undefined ? {} : { 'filter[type]': filters.type }),
        ...(filters.region === undefined ? {} : { 'filter[region]': filters.region }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
        ...pageQuery(page),
      },
    },
  })

  return toPage(data, (resource) => CacheModel.fromResource(resource))
}

const fetchCache = (context: ResolverContext, id: string): Promise<Cache | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/caches/{cache}', {
      params: { path: { cache: id } },
    })

    return data === undefined ? null : CacheModel.fromResource(data.data)
  })

/** How a cache reads in a table — the list command and the picker share it. */
export const CACHE_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Status', 'Region', 'Size'],
  row: (cache: Cache) => [cache.id, cache.name, cache.type, cache.status, cache.region, cache.size],
}

export const resolveCache = resolver<Cache>({
  label: 'Cache',
  listCommand: 'cache:list',
  isId: (identifier) => identifier.startsWith(ID_PREFIX.cache),
  id: (cache) => cache.id,
  name: (cache) => cache.name,
  fetchOne: fetchCache,
  fetchPage: (context, page) => fetchCaches(context, page),
  columns: CACHE_COLUMNS,
})
