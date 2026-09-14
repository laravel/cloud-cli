import { CloudError } from './errors.js'
import type { ResolverContext } from './resolvers.js'

/**
 * The shape every `app/Resolvers/*Resolver.php` has: try the identifier as an id, fall back to
 * matching a name in the list, and failing that offer the list to pick from. Application,
 * environment and deployment each have something extra — a local config, a git branch, a parent —
 * and keep their own files; everything else is this.
 */

/**
 * How a resource is named in each place it is named, because the PHP's wording is irregular: a
 * bucket key shows as `Key`, is fetched as `keys` and is missing as a `bucket key`. Only the
 * departures are spelled out; the rest fall out of the label.
 */
export type ResourceWords = {
  /** "Fetching {singular}..." Defaults to the label, lowercased. */
  singular?: string
  /** "Fetching {plural}...", "Multiple {plural} found". Defaults to `singular` + "s". */
  plural?: string
  /** "Unable to resolve {subject}: ..." Defaults to `singular`. */
  subject?: string
  /** "Provide a valid {identifier}." Defaults to "{singular} ID or name". */
  identifier?: string
  /** "...to see available {available}." Defaults to `plural`. */
  available?: string
}

export type Resolvable<T> = {
  /** Singular, as it appears in the prompt label and the answered box: `Cache`, `Domain`. */
  label: string
  /** The command that lists them, named in the failure so there is somewhere to go next. */
  listCommand: string
  words?: ResourceWords
  /** Tells an id from a name. A database uses a predicate rather than a prefix. */
  isId: (identifier: string) => boolean
  id: (item: T) => string
  name: (item: T) => string
  fetchOne: (context: ResolverContext, id: string) => Promise<T | null>
  fetchAll: (context: ResolverContext) => Promise<T[]>
}

type Words = Required<ResourceWords>

function wordsFor<T>(resource: Resolvable<T>): Words {
  const given = resource.words ?? {}
  const singular = given.singular ?? resource.label.toLowerCase()
  const plural = given.plural ?? `${singular}s`

  return {
    singular,
    plural,
    subject: given.subject ?? singular,
    identifier: given.identifier ?? `${singular} ID or name`,
    available: given.available ?? plural,
  }
}

/** English, not grammar: only the handful of vowel-initial nouns here ever reach it. */
const article = (noun: string): string => ('aeiou'.includes(noun[0] ?? '') ? 'an' : 'a')

export function resolver<T>(resource: Resolvable<T>) {
  const words = wordsFor(resource)

  return async function resolve(
    context: ResolverContext,
    identifier?: string,
    options: { announce?: boolean | undefined } = {},
  ): Promise<T> {
    const found =
      (identifier === undefined
        ? null
        : await fromIdentifier(context, resource, words, identifier)) ??
      (await fromList(context, resource, words))

    if (found === null) {
      throw new CloudError(
        `Unable to resolve ${words.subject}: ${identifier ?? `Provide a valid ${words.identifier}.`}. Run \`cloud ${resource.listCommand} --json\` to see available ${words.available}.`,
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
  words: Words,
  identifier: string,
): Promise<Found<T> | null> {
  if (resource.isId(identifier)) {
    const item = await context.ui.spin(`Fetching ${words.singular}...`, () =>
      resource.fetchOne(context, identifier),
    )

    if (item !== null) {
      return { item, announced: false }
    }
  }

  const wanted = identifier.toLowerCase()

  const match = (await fetchAll(context, resource, words)).find(
    (item) =>
      resource.id(item).toLowerCase() === wanted || resource.name(item).toLowerCase() === wanted,
  )

  return match === undefined ? null : { item: match, announced: false }
}

async function fromList<T>(
  context: ResolverContext,
  resource: Resolvable<T>,
  words: Words,
): Promise<Found<T> | null> {
  const items = await fetchAll(context, resource, words)
  const [sole] = items

  if (items.length === 0) {
    return null
  }

  if (items.length === 1 && sole !== undefined) {
    return { item: sole, announced: false }
  }

  if (!context.interactive) {
    throw new CloudError(
      `Multiple ${words.plural} found. Provide ${article(words.identifier)} ${words.identifier}.`,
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

const fetchAll = <T>(
  context: ResolverContext,
  resource: Resolvable<T>,
  words: Words,
): Promise<T[]> => context.ui.spin(`Fetching ${words.plural}...`, () => resource.fetchAll(context))
