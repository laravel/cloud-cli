import type { Page } from '../api/pages.js'
import { CloudError } from './errors.js'
import { feedFor, listing, type Listing } from './listing.js'
import type { ResolverContext } from './resolvers.js'

/**
 * The shape every resolver has: try the identifier as an id, fall back to matching a name in the
 * list, and failing that offer the list to pick from. Application, environment and deployment each
 * have something extra — a local config, a git branch, a parent — and keep their own files;
 * everything else is this.
 */

/** A table's shape. The id is not in `row` — it leads every row and is added by whoever draws it. */
/** One table row, the id first. */
type DataTableRow = readonly string[]

export type Columns<T> = { headers: readonly string[]; row: (item: T) => readonly string[] }

/** Only the departures a lowercased label cannot give: a capital, an irregular plural. */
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
  /** One page of the list. `name` is only passed when `filtersByName` says it is honored. */
  fetchPage: (context: ResolverContext, page: number, name?: string) => Promise<Page<T>>
  /**
   * The endpoint takes `filter[name]` (or `filter[key]`), so a name is one request rather than a
   * walk through every page. The filter is a partial match, so the exact one is still picked out
   * here — asking for `api` also returns `api-staging`.
   */
  filtersByName?: boolean
  /**
   * The parent this resource lives inside — the cluster a database is in, the environment an
   * instance belongs to — resolved before the list is fetched.
   *
   * It has to happen out here because resolving a parent can ask a question, and a prompt cannot
   * open inside the spinner that `fetchOne` and `fetchPage` run under. Memoize it, so the lookup
   * the fetches do afterwards is free.
   */
  scope?: (context: ResolverContext) => Promise<unknown>
  /**
   * Whether the id path needs the parent as well.
   *
   * Almost never: a domain, a command, a background process, a snapshot and a websocket
   * application each have an endpoint that takes the id on its own, so asking which environment
   * first is a question with no purpose — and a fatal one where nobody can answer it. That is how
   * `domain:update` came to fail on its closing re-fetch with "Multiple environments found":
   * it re-fetches by id, non-interactively, and the resolver stopped to resolve a parent the
   * request does not take.
   *
   * A database is the exception, and the reason this is a choice at all: there is no
   * `/databases/{database}`, so even a known id is found by listing its cluster.
   */
  idNeedsScope?: boolean
  /**
   * What to show when the list has to be offered. With columns it is the same table `*:list`
   * draws, so picking a resource looks the same wherever you are asked; without them it is a
   * searchable select.
   *
   * Left off deliberately for the short nested ones — an environment list is usually two rows, and
   * a viewport with headers and a scrollbar for two rows is worse than a select. Resolvers nest,
   * so `instance:get` would otherwise open two full-height tables back to back.
   */
  columns?: Columns<T>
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
    // One per resolution, so a name that was not found and the picker that follows share pages.
    const everything = listing((page) => resource.fetchPage(context, page), {
      noun: words.plural,
      hint: `Provide ${article(words.identifier)} ${words.identifier}.`,
    })

    const found =
      (identifier === undefined
        ? null
        : await fromIdentifier(context, resource, words, identifier, everything)) ??
      (await fromList(context, resource, words, everything, options.announce !== false))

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
  everything: Listing<T>,
): Promise<Found<T> | null> {
  if (resource.isId(identifier)) {
    // Ahead of the spinner, and only for the resources that need it: resolving a parent may ask a
    // question, and a spinner cannot host a prompt.
    if (resource.idNeedsScope === true) {
      await resource.scope?.(context)
    }

    const item = await context.ui.spin(`Fetching ${words.singular}...`, () =>
      resource.fetchOne(context, identifier),
    )

    if (item !== null) {
      return { item, announced: false }
    }
  }

  const wanted = identifier.toLowerCase()

  const searched =
    resource.filtersByName === true
      ? listing((page) => resource.fetchPage(context, page, identifier), {
          noun: words.plural,
          hint: `Provide ${article(words.identifier)} ${words.identifier}.`,
        })
      : everything

  const match = await fetching(context, resource, words, () =>
    searched.find(
      (item) =>
        resource.id(item).toLowerCase() === wanted || resource.name(item).toLowerCase() === wanted,
    ),
  )

  return match === undefined ? null : { item: match, announced: false }
}

async function fromList<T>(
  context: ResolverContext,
  resource: Resolvable<T>,
  words: Words,
  everything: Listing<T>,
  announce: boolean,
): Promise<Found<T> | null> {
  // A name that was looked for and not found has already fetched at least a page.
  if (everything.items.length === 0 && !everything.done) {
    await fetching(context, resource, words, () => everything.more())
  }

  const { items } = everything
  const [sole] = items

  // An empty list is not a failure to find what was named — there is nothing to name. Saying
  // "provide a valid snapshot ID" when the cluster has no snapshots is advice nobody can take.
  if (items.length === 0) {
    throw new CloudError(`No ${words.plural} found.`, {
      code: 'resource_not_found',
      tone: 'warning',
    })
  }

  if (items.length === 1 && everything.done && sole !== undefined) {
    return { item: sole, announced: false }
  }

  if (!context.interactive) {
    throw new CloudError(
      `Multiple ${words.plural} found. Provide ${article(words.identifier)} ${words.identifier}.`,
      { code: 'resource_not_found' },
    )
  }

  const item = await choose(context, resource, words, everything, announce)

  return item === null ? null : { item, announced: true }
}

/** The table when the resource describes its columns, the select when it does not. */
async function choose<T>(
  context: ResolverContext,
  resource: Resolvable<T>,
  words: Words,
  everything: Listing<T>,
  announce: boolean,
): Promise<T | null> {
  const { columns } = resource

  if (columns === undefined) {
    // A select has no way to ask for more, and the resources without columns are the short nested
    // lists, so it gets all of them.
    const items = everything.done
      ? everything.items
      : await fetching(context, resource, words, () => everything.all())

    const id = await context.ui.select({
      label: resource.label,
      options: items.map((item) => ({ value: resource.id(item), label: resource.name(item) })),
      info: (option) => option?.value,
      searchable: true,
      announce,
    })

    return items.find((item) => resource.id(item) === id) ?? null
  }

  // Search results can be rows the table never loaded, so what it hands back is found by id here
  // rather than by position.
  const seen = new Map<string, T>()

  const toRows = (items: readonly T[]): DataTableRow[] =>
    items.map((item) => {
      seen.set(resource.id(item), item)

      return [resource.id(item), ...columns.row(item)]
    })

  const search = resource.filtersByName
    ? async (query: string) => toRows((await resource.fetchPage(context, 1, query)).items)
    : undefined

  const chosen = await context.ui.dataTable({
    title: resource.label,
    headers: columns.headers,
    // Collapses to the same box the select would, so the answer reads the same either way.
    describe: (row) => ({ value: row[1] ?? '', info: row[0], title: resource.label }),
    rows: toRows(everything.items),
    feed: feedFor(everything, toRows, search),
    announce,
  })

  return chosen === null ? null : (seen.get(chosen[0] ?? '') ?? null)
}

async function fetching<T, R>(
  context: ResolverContext,
  resource: Resolvable<T>,
  words: Words,
  work: () => Promise<R>,
): Promise<R> {
  // Same reason as above: the parent is resolved out here, so the spinner only ever covers a
  // request. `scope` is memoized, so asking twice costs nothing.
  await resource.scope?.(context)

  return context.ui.spin(`Fetching ${words.plural}...`, work)
}
