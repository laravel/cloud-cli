import type { ResolverContext } from './resolvers.js'

/**
 * Whichever region the organization already uses most, falling back to the long-standing one.
 * This is the reason a create command that never mentions applications still fetches them.
 */
export async function defaultRegion(context: ResolverContext): Promise<string> {
  // The first page only: a hundred applications is a fair sample of where an organization lives,
  // and walking the rest would make every create command pay for a guess.
  const { data } = await context.ui.spin('Fetching applications...', () =>
    context.client.GET('/applications'),
  )

  const regions = new Map<string, { count: number; newest: string }>()

  for (const resource of data?.data ?? []) {
    const region = resource.attributes?.region

    if (region === undefined) {
      continue
    }

    const createdAt = resource.attributes?.created_at ?? ''
    const seen = regions.get(region) ?? { count: 0, newest: '' }

    regions.set(region, {
      count: seen.count + 1,
      newest: createdAt > seen.newest ? createdAt : seen.newest,
    })
  }

  // On a tie, the region someone chose last says more about where they deploy now.
  const [most] = [...regions.entries()].sort(
    ([, a], [, b]) => b.count - a.count || b.newest.localeCompare(a.newest),
  )

  return most?.[0] ?? 'us-east-2'
}
