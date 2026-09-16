import { CacheModel } from '../models/cache.js'
import type { Cache } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export const fetchCaches = async (context: ResolverContext): Promise<Cache[]> => {
  const { data } = await context.client.GET('/caches', {
    params: { query: { include: ['environments'] } },
  })

  return (data?.data ?? []).map((resource) => CacheModel.fromResource(resource))
}

const fetchCache = async (context: ResolverContext, id: string): Promise<Cache | null> => {
  const { CloudApiError } = await import('../api/errors.js')

  try {
    const { data } = await context.client.GET('/caches/{cache}', {
      params: { path: { cache: id } },
    })

    return data === undefined ? null : CacheModel.fromResource(data.data)
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}

/** How a cache reads in a table — the list command and the picker share it. */
export const CACHE_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Status', 'Region', 'Size'],
  row: (cache: Cache) => [cache.name, cache.type, cache.status, cache.region, cache.size],
}

export const resolveCache = resolver<Cache>({
  label: 'Cache',
  listCommand: 'cache:list',
  isId: (identifier) => identifier.startsWith(ID_PREFIX.cache),
  id: (cache) => cache.id,
  name: (cache) => cache.name,
  fetchOne: fetchCache,
  fetchAll: fetchCaches,
  columns: CACHE_COLUMNS,
})
