import type { ResolverContext } from './resolvers.js'

/**
 * What an instance can be sized as. The API groups them — `general` and `managed_queue` — and the
 * `--json` shape keeps those groups, which is what `InstanceSizes` does in the PHP. Every prompt
 * wants one flat list instead, which is its `all()`.
 */

export type InstanceSize = {
  name: string
  label: string
  description: string
  cpuType: string
  computeClass: string
  cpuCount: number
  memoryMib: number
}

export type InstanceSizeCategories = { categories: Record<string, InstanceSize[]> }

export async function fetchInstanceSizeCategories(
  context: ResolverContext,
): Promise<InstanceSizeCategories> {
  const { data } = await context.client.GET('/instances/sizes')
  const categories: Record<string, InstanceSize[]> = {}

  for (const [name, sizes] of Object.entries(data?.data ?? {})) {
    categories[name] = sizes.map((size) => ({
      name: size.name,
      label: size.label,
      description: size.description,
      cpuType: size.cpu_type,
      computeClass: size.compute_class,
      cpuCount: size.cpu_count,
      memoryMib: size.memory_mib,
    }))
  }

  return { categories }
}

export const fetchInstanceSizes = async (context: ResolverContext): Promise<InstanceSize[]> =>
  Object.values((await fetchInstanceSizeCategories(context)).categories).flat()
