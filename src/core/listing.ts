import type { Page } from '../api/pages.js'
import { CloudError } from './errors.js'

/**
 * A list fetched a page at a time, only as far as something needs it.
 *
 * Every list endpoint pages at 100, and a list read once and trusted stops there without a word:
 * an application past the first hundred could not be found by name, and `--json` handed back a
 * hundred deployments of twenty thousand. A listing is the one place that knows there may be more.
 *
 * `limit` bounds how far it will go. A walk to the end of twenty thousand deployments is two
 * hundred requests and a payload nobody asked for, so what a command *prints* stops at the limit
 * and says so.
 *
 * Everything else — a lookup, a whole set read to work with — stops at `CEILING` and **fails**
 * there. A lookup that gives up quietly reads as "not found", and a partial set reads as the whole
 * one; either is the silent truncation this exists to end, with a bigger number. An explicit
 * limit, even an infinite one (`--limit=0`), is somebody saying how far to go, so it has none.
 */
export type Listing<T> = {
  /** Everything fetched so far, clipped to the limit. */
  readonly items: readonly T[]
  /** Across every page, when the API said. */
  readonly total: number | null
  /** Nothing left to fetch, or the limit reached. */
  readonly done: boolean
  /** Stopped by the limit while the API had more. */
  readonly truncated: boolean
  readonly limit: number
  /** One more page. Concurrent calls share the request in flight. */
  more: () => Promise<readonly T[]>
  /** Every page up to the limit. */
  all: () => Promise<readonly T[]>
  /** The first match, fetching only until it turns up. */
  find: (predicate: (item: T) => boolean) => Promise<T | undefined>
}

/** What a list prints when nothing says otherwise: ten requests. */
export const DEFAULT_LIMIT = 1000

/** How far a walk with no limit goes before it refuses: fifty requests. */
export const CEILING = 5000

export type ListingOptions = {
  limit?: number
  /** What the items are, for the error at the ceiling: `applications`. */
  noun?: string
  /** What to do instead, when there is something: `Provide an application ID.` */
  hint?: string
}

export function listing<T>(
  fetchPage: (page: number) => Promise<Page<T>>,
  options: ListingOptions = {},
): Listing<T> {
  const limit = options.limit ?? CEILING
  const ceilinged = options.limit === undefined
  const items: T[] = []
  let next = 1
  let total: number | null = null
  let exhausted = false
  let overflowed = false
  let pending: Promise<readonly T[]> | undefined

  const done = (): boolean => exhausted || items.length >= limit

  async function load(): Promise<readonly T[]> {
    const page = await fetchPage(next)
    const room = limit - items.length
    const kept = page.items.slice(0, room)

    items.push(...kept)
    total = page.total
    next += 1
    exhausted = page.last || page.items.length === 0
    overflowed = page.items.length > kept.length || (!exhausted && items.length >= limit)

    return kept
  }

  /** Only a walk that set out to reach the end fails here; scrolling a table just stops. */
  const refuse = (): never => {
    const noun = options.noun ?? 'items'
    const hint = options.hint === undefined ? '' : ` ${options.hint}`

    throw new CloudError(
      `Stopped after ${CEILING.toLocaleString('en-US')} ${noun}, the most the CLI reads in one go.${hint}`,
      { code: 'too_many_results' },
    )
  }

  function more(): Promise<readonly T[]> {
    if (done()) {
      return Promise.resolve([])
    }

    pending ??= load().finally(() => {
      pending = undefined
    })

    return pending
  }

  return {
    get items() {
      return items
    },
    get total() {
      return total
    },
    get done() {
      return done()
    },
    get truncated() {
      return overflowed
    },
    limit,
    more,
    async all() {
      while (!done()) {
        await more()
      }

      if (ceilinged && overflowed) {
        refuse()
      }

      return items
    },
    async find(predicate) {
      let checked = 0

      for (;;) {
        const found = items.slice(checked).find(predicate)

        if (found !== undefined) {
          return found
        }

        checked = items.length

        if (done()) {
          return ceilinged && overflowed ? refuse() : undefined
        }

        await more()
      }
    },
  }
}

type Row = readonly string[]

/**
 * What a table needs to ask a listing for more — `DataTableFeed`, built here so `browse` and the
 * resolver's picker cannot drift. The total is what the table can reach, so a limit caps it.
 */
export const feedFor = <T>(
  source: Listing<T>,
  toRows: (items: readonly T[]) => Row[],
  search?: (query: string) => Promise<readonly Row[]>,
) => ({
  total: source.total === null ? null : Math.min(source.total, source.limit),
  done: source.done,
  more: async () => {
    const rows = toRows(await source.more())

    return { rows, done: source.done, capped: source.truncated }
  },
  search,
})

/**
 * Every page, for the callers that need the whole set to work with rather than to print — what is
 * attached, what a delete would take with it. Refuses at the ceiling, like a lookup.
 */
export const allOf = <T>(
  fetchPage: (page: number) => Promise<Page<T>>,
  noun: string,
): Promise<readonly T[]> => listing(fetchPage, { noun }).all()
