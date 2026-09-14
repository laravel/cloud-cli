import type { Region } from '../api/requests.js'
import type { ResolverContext } from './resolvers.js'

/** The regions Cloud runs in. Port of `MetaResource::regions()`. */
export const fetchRegions = async (
  context: ResolverContext,
): Promise<{ value: Region; label: string }[]> => {
  const { data } = await context.client.GET('/meta/regions')

  // Label only. The response also carries a flag emoji, which the PHP never shows.
  return (data?.data ?? []).map((region) => ({ value: region.region, label: region.label }))
}
