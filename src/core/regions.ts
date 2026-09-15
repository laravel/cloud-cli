import type { Region } from '../api/requests.js'
import type { ResolverContext } from './resolvers.js'

/** The regions Cloud runs in. Every command that offers a region reads them from here. */
export const fetchRegions = async (
  context: ResolverContext,
): Promise<{ value: Region; label: string }[]> => {
  const { data } = await context.client.GET('/meta/regions')

  // Label only. The response also carries a `flag`, which does not render as a glyph in every
  // terminal — it came out as `us US East (Ohio)` — and the label already names the place.
  return (data?.data ?? []).map((region) => ({ value: region.region, label: region.label }))
}
