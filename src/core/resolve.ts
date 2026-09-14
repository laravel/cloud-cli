import { CloudError } from './errors.js'
import type { ResolverContext } from './resolvers.js'

/**
 * The shape every `app/Resolvers/*Resolver.php` has: try the identifier as an id, fall back to
 * matching a name in the list, and failing that offer the list to pick from. Application,
 * environment and deployment each have something extra — a local config, a git branch, a parent —
 * and keep their own files; everything else is this.
 */

export type Resolvable<T> = {
  /** Singular, as it appears in the prompt label and the error: `Cache`, `Domain`. */
  label: string
  /** The command that lists them, named in the failure so there is somewhere to go next. */
  listCommand: string
  /** Tells an id from a name. A database uses a predicate rather than a prefix. */
  isId: (identifier: string) => boolean
  id: (item: T) => string
  name: (item: T) => string
  fetchOne: (context: ResolverContext, id: string) => Promise<T | null>
  fetchAll: (context: ResolverContext) => Promise<T[]>
}

export function resolver<T>(resource: Resolvable<T>) {
  const lower = resource.label.toLowerCase()

  return async function resolve(
    context: ResolverContext,
    identifier?: string,
    options: { announce?: boolean } = {},
  ): Promise<T> {
    const found =
      (identifier === undefined ? null : await fromIdentifier(context, resource, identifier)) ??
      (await fromList(context, resource))

    if (found === null) {
      throw new CloudError(
        `Unable to resolve ${lower}: ${identifier ?? `Provide a valid ${lower} ID or name.`}. Run \`cloud ${resource.listCommand} --json\` to see available ${lower}s.`,
        { code: 'resource_not_found' },
      )
    }

    if (!found.announced && options.announce !== false) {
      context.ui.answered(resource.label, resource.name(found.item), resource.id(found.item))
    }

    return found.item
  }
}

/** A pick from a list has already shown itself, so it is not announced a second time. */
type Found<T> = { item: T; announced: boolean }

async function fromIdentifier<T>(
  context: ResolverContext,
  resource: Resolvable<T>,
  identifier: string,
): Promise<Found<T> | null> {
  if (resource.isId(identifier)) {
    const item = await context.ui.spin(`Fetching ${resource.label.toLowerCase()}...`, () =>
      resource.fetchOne(context, identifier),
    )

    if (item !== null) {
      return { item, announced: false }
    }
  }

  const wanted = identifier.toLowerCase()

  const match = (await fetchAll(context, resource)).find(
    (item) =>
      resource.id(item).toLowerCase() === wanted || resource.name(item).toLowerCase() === wanted,
  )

  return match === undefined ? null : { item: match, announced: false }
}

async function fromList<T>(
  context: ResolverContext,
  resource: Resolvable<T>,
): Promise<Found<T> | null> {
  const items = await fetchAll(context, resource)
  const [sole] = items

  if (items.length === 0) {
    return null
  }

  if (items.length === 1 && sole !== undefined) {
    return { item: sole, announced: false }
  }

  if (!context.interactive) {
    throw new CloudError(
      `Multiple ${resource.label.toLowerCase()}s found. Provide a ${resource.label.toLowerCase()} ID or name.`,
      { code: 'resource_not_found' },
    )
  }

  const chosen = await context.ui.select({
    label: resource.label,
    options: items.map((item) => ({ value: resource.id(item), label: resource.name(item) })),
    info: (option) => option?.value,
    searchable: true,
  })

  const item = items.find((candidate) => resource.id(candidate) === chosen)

  return item === undefined ? null : { item, announced: true }
}

const fetchAll = <T>(context: ResolverContext, resource: Resolvable<T>): Promise<T[]> =>
  context.ui.spin(`Fetching ${resource.label.toLowerCase()}s...`, () => resource.fetchAll(context))
