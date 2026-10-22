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
    sizes: type.sizes.map((size) => ({
      value: size.value,
      label: size.label,
      supportsHibernation: size.supports_hibernation,
    })),
    supportsAutoUpgrade: type.supports_auto_upgrade,
    supportsEvictionPolicy: type.supports_eviction_policy,
    supportsHibernation: type.supports_hibernation,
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
 * Whether scale to zero is offered: the type has to have it and so does the size, since only
 * some sizes of a type that can sleep may. A size the type no longer lists goes by the type.
 */
export function offersScaleToZero(type: CacheType | undefined, size: string): boolean {
  if (type?.supportsHibernation !== true) {
    return false
  }

  return type.sizes.find((candidate) => candidate.value === size)?.supportsHibernation ?? true
}

/** The API's own rule for a cache name, checked as it is typed. */
export function validateCacheName(value: string): string | undefined {
  if (value.length < 2) {
    return 'Name must be at least 2 characters'
  }

  if (value.length > 40) {
    return 'Name must be 40 characters or fewer'
  }

  return /^[a-z0-9_-]+$/.test(value)
    ? undefined
    : 'Name may only contain lowercase letters, numbers, dashes, and underscores'
}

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
