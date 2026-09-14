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
