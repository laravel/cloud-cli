import type { ResolverContext } from './resolvers.js'

/**
 * What an instance can be sized as.
 *
 * **The API's two groups are the answer to which sizes an instance may take**, and they are not
 * interchangeable: `CreateInstanceRequest` rejects a managed-queue size for anything else and a
 * general size for a managed queue, with the same sentence either way — "The size value is
 * invalid." Flattening the groups and then working the split back out from the names is what broke
 * three commands at once, so the group is asked for by name here and the flat list is gone.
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

/** The groups `/instances/sizes` answers with. An instance's type picks one. */
export type SizeCategory = 'general' | 'managed_queue'

export type InstanceSizeCategories = { categories: Record<SizeCategory, InstanceSize[]> }

export async function fetchInstanceSizeCategories(
  context: ResolverContext,
): Promise<InstanceSizeCategories> {
  const { data } = await context.client.GET('/instances/sizes')

  return {
    categories: {
      general: (data?.data.general ?? []).map(toSize),
      managed_queue: (data?.data.managed_queue ?? []).map(toSize),
    },
  }
}

export const fetchInstanceSizes = async (
  context: ResolverContext,
  category: SizeCategory,
): Promise<InstanceSize[]> => (await fetchInstanceSizeCategories(context)).categories[category]

/** The group an instance of this type is sized from. */
export const categoryForInstanceType = (type: string): SizeCategory =>
  type === 'managed_queue' ? 'managed_queue' : 'general'

/**
 * How a size reads in a picker.
 *
 * The tier is in `label` and the hardware in `description`, and neither alone tells every size
 * apart: a Flex and a Pro of the same shape both describe as `1 vCPU · 1 GiB RAM`, and the two
 * generations of managed-queue size both describe as `256 MiB`. The name settles it, and it is
 * what `--size` takes.
 */
export const sizeOption = (size: InstanceSize): { value: string; label: string } => ({
  value: size.name,
  label: `${size.label} · ${size.description} (${size.name})`,
})

/**
 * Whether a managed-queue size belongs to the current generation.
 *
 * `/instances/sizes` sends every managed-queue size there has ever been, previous generation
 * first, and which of the two an organization may create is decided by a feature flag the public
 * API never exposes — so the CLI cannot narrow the list and the API answers a wrong-generation
 * size with "The size value is invalid." What it can do is open the picker on a current size and
 * send the body that generation takes. The current generation's names are the dot-separated ones.
 */
export const isCurrentGeneration = (size: string): boolean => size.startsWith('mq.')

/** Current generation first, each group in the order the API sent it. */
export const byGeneration = (sizes: readonly InstanceSize[]): InstanceSize[] => [
  ...sizes.filter((size) => isCurrentGeneration(size.name)),
  ...sizes.filter((size) => !isCurrentGeneration(size.name)),
]

const toSize = (size: {
  name: string
  label: string
  description: string
  cpu_type: string
  compute_class: string
  cpu_count: number
  memory_mib: number
}): InstanceSize => ({
  name: size.name,
  label: size.label,
  description: size.description,
  cpuType: size.cpu_type,
  computeClass: size.compute_class,
  cpuCount: size.cpu_count,
  memoryMib: size.memory_mib,
})
