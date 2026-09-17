import type { ResolverContext } from './resolvers.js'

/**
 * Whichever region the organization already uses most, falling back to the long-standing one.
 * Port of `Concerns\\DeterminesDefaultRegion`, and the reason a create command that never
 * mentions applications still fetches them.
 */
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
