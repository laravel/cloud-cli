import type { CacheEvictionPolicy, CacheSize } from '../api/requests.js'
import type { CacheType, CacheTypeSize } from '../models/types.js'
import { CloudError } from './errors.js'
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

/**
 * A size this cache type actually offers, checked against the list the API just served.
 *
 * `/caches/types` answers with a bare `string` while the request wants `CacheSize`, an enum of
 * every size that has ever existed — the retired `250mb` beside the current `valkey-flex-250mb`.
 * Matching the value against the static list would refuse a size the API added since the spec was
 * vendored; matching it against what the API just sent cannot. So the enum is asserted rather
 * than checked, and the checking is done here, where a wrong `--size` is refused by name and told
 * what the type does offer instead of coming back as "The selected size is invalid."
 */
export function requireSize(sizes: readonly CacheTypeSize[], value: string): CacheSize {
  const offered = sizes.find((size) => size.value === value)

  if (offered === undefined) {
    throw new CloudError(
      `Unknown size [${value}]. Use one of: ${sizes.map((size) => size.value).join(', ')}.`,
    )
  }

  return offered.value as CacheSize
}

/**
 * Which settings a cache type has. Both rules are mirrored from `app/Enums/CacheType.php`, and
 * neither is discoverable: `/caches/types` publishes `supports_auto_upgrade` and nothing else,
 * while `supportsEvictionPolicy()` and `supportsHibernation()` reach only the dashboard's own
 * resource. That is the kind of rule that has gone stale here twice — see API-NOTES.
 *
 * Getting one wrong is a setting nobody can reach, or a flag refused on a cache that has it.
 */
export const EVICTION_POLICY_TYPES = [
  'laravel_valkey',
  'aws_elasticache_redis',
  'aws_elasticache_valkey',
] as const

export const SCALE_TO_ZERO_TYPES = ['laravel_valkey'] as const

export const supportsEvictionPolicy = (type: string): boolean =>
  EVICTION_POLICY_TYPES.includes(type as (typeof EVICTION_POLICY_TYPES)[number])

export const supportsScaleToZero = (type: string): boolean =>
  SCALE_TO_ZERO_TYPES.includes(type as (typeof SCALE_TO_ZERO_TYPES)[number])

/** Typed against the spec's own enum, so a misspelled policy is a build error rather than a 422. */
export const EVICTION_POLICIES: { value: CacheEvictionPolicy; label: string }[] = [
  { value: 'allkeys-lru', label: 'All keys LRU' },
  { value: 'noeviction', label: 'No eviction' },
  { value: 'volatile-lru', label: 'Volatile LRU' },
  { value: 'allkeys-random', label: 'All keys random' },
  { value: 'volatile-random', label: 'Volatile random' },
  { value: 'volatile-ttl', label: 'Volatile TTL' },
  { value: 'allkeys-lfu', label: 'All keys LFU' },
  { value: 'volatile-lfu', label: 'Volatile LFU' },
]
