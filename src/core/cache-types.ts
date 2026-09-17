import type { CacheType } from '../models/types.js'
import type { ResolverContext } from './resolvers.js'

/**
 * What a cache can be. Not a JSON:API resource — a plain list off `/caches/types` — so it has no
 * model, just this.
 */
export const fetchCacheTypes = async (context: ResolverContext): Promise<CacheType[]> => {
  const { data } = await context.client.GET('/caches/types')

  return (data?.data ?? []).map((type) => ({
    type: type.type,
    label: type.label,
    regions: [...type.regions],
    sizes: type.sizes.map((size) => ({ value: size.value, label: size.label })),
    supportsAutoUpgrade: type.supports_auto_upgrade,
  }))
}

/** Only Valkey has an eviction policy to choose; the other types ignore the field. */
export const VALKEY = 'laravel_valkey'

export const EVICTION_POLICIES = [
  { value: 'allkeys-lru', label: 'All keys LRU' },
  { value: 'noeviction', label: 'No eviction' },
  { value: 'volatile-lru', label: 'Volatile LRU' },
  { value: 'allkeys-random', label: 'All keys random' },
  { value: 'volatile-random', label: 'Volatile random' },
  { value: 'volatile-ttl', label: 'Volatile TTL' },
  { value: 'allkeys-lfu', label: 'All keys LFU' },
  { value: 'volatile-lfu', label: 'Volatile LFU' },
]
