import type { ResolverContext } from './resolvers.js'

/**
 * What an instance can be sized as. The API groups them — `general` and `managed_queue` — and
 * every caller wants one flat list, which is what `InstanceSizes::all()` does in the PHP.
 */

export type InstanceSize = { name: string; label: string; description: string }

export async function fetchInstanceSizes(context: ResolverContext): Promise<InstanceSize[]> {
  const { data } = await context.client.GET('/instances/sizes')

  return Object.values(data?.data ?? {})
    .flat()
    .map((size) => ({ name: size.name, label: size.label, description: size.description }))
}
