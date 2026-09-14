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

/** Whichever region the organisation already uses most, falling back to the long-standing one. */
export async function defaultRegion(context: ResolverContext): Promise<string> {
  const { data } = await context.ui.spin('Fetching applications...', () =>
    context.client.GET('/applications'),
  )

  const counts = new Map<string, number>()

  for (const resource of data?.data ?? []) {
    const region = resource.attributes?.region

    if (region !== undefined) {
      counts.set(region, (counts.get(region) ?? 0) + 1)
    }
  }

  const [most] = [...counts.entries()].sort(([, a], [, b]) => b - a)

  return most?.[0] ?? 'us-east-2'
}

export const fetchRegions = async (
  context: ResolverContext,
): Promise<{ value: string; label: string }[]> => {
  const { data } = await context.client.GET('/meta/regions')

  // Label only. The response also carries a flag emoji, which the PHP never shows.
  return (data?.data ?? []).map((region) => ({ value: region.region, label: region.label }))
}
