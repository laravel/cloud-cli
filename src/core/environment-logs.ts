import type { operations } from '../api/schema.js'
import { fromEntry } from '../models/environment-log.js'
import type { EnvironmentLog } from '../models/types.js'
import type { ResolverContext } from './resolvers.js'

/**
 * Reading an environment's logs.
 *
 * **A page is the newest entries in the window, and the cursor points back in time.** The API
 * answers with up to a page of the latest entries, oldest first, and `meta.cursor` fetches the
 * page before it. So a cursor can reach further into the past, but never forward: polling with
 * one returns nothing new, ever.
 */

export type LogPage = {
  logs: EnvironmentLog[]
  /** Fetches the page before this one. Null on the last page. */
  cursor: string | null
}

type WireQuery = operations['public.environments.logs.index']['parameters']['query']

export const LOG_TYPES = ['all', 'application', 'access'] as const satisfies readonly NonNullable<
  WireQuery['type']
>[]

/** What narrows the logs, held apart from the window so a tail keeps it on every poll. */
export type LogFilters = {
  type?: (typeof LOG_TYPES)[number] | undefined
  query?: string | undefined
  caseSensitive?: boolean | undefined
  wholeWord?: boolean | undefined
  instances?: readonly string[] | undefined
}

export type LogQuery = LogFilters & {
  from: Date
  to: Date
  cursor?: string | undefined
}

/** Enough pages for any `--tail` anyone types, short of walking a busy week of logs. */
const MAX_PAGES = 50

/**
 * The window's newest entries, oldest first, walking back a page at a time until `enough` are in
 * hand or the window runs out.
 */
export async function fetchBack(
  context: ResolverContext,
  environmentId: string,
  query: LogQuery,
  enough: number = Number.POSITIVE_INFINITY,
): Promise<EnvironmentLog[]> {
  const pages: EnvironmentLog[][] = []
  let cursor = query.cursor
  let count = 0

  for (let fetched = 0; fetched < MAX_PAGES; fetched++) {
    const page = await fetchLogs(context, environmentId, { ...query, cursor })

    pages.unshift(page.logs)
    count += page.logs.length

    if (page.cursor === null || page.logs.length === 0 || count >= enough) {
      break
    }

    cursor = page.cursor
  }

  return pages.flat()
}

/**
 * What a tail polls with: entries since the newest one already shown.
 *
 * Timestamps are to the second, so the window starts *at* that second and the entries already
 * shown in it are dropped by content. Starting just after it would lose whatever else landed in
 * the same second.
 */
export function since(shown: readonly EnvironmentLog[], from: Date) {
  let after = from.toISOString()
  let atBoundary = new Set<string>()

  const remember = (entries: readonly EnvironmentLog[]): void => {
    const newest = entries.at(-1)?.loggedAt

    if (newest === undefined || newest === '') {
      return
    }

    if (newest !== after) {
      after = newest
      atBoundary = new Set()
    }

    for (const entry of entries) {
      if (entry.loggedAt === after) {
        atBoundary.add(JSON.stringify(entry))
      }
    }
  }

  remember(shown)

  return {
    from: (): Date => new Date(after),
    fresh(entries: readonly EnvironmentLog[]): EnvironmentLog[] {
      const unseen = entries.filter(
        (entry) => !(entry.loggedAt === after && atBoundary.has(JSON.stringify(entry))),
      )

      remember(unseen)

      return unseen
    },
  }
}

export async function fetchLogs(
  context: ResolverContext,
  environmentId: string,
  query: LogQuery,
): Promise<LogPage> {
  const { data } = await context.client.GET('/environments/{environment}/logs', {
    params: {
      path: { environment: environmentId },
      query: {
        from: query.from.toISOString(),
        to: query.to.toISOString(),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        ...(query.type === undefined ? {} : { type: query.type }),
        ...(query.query === undefined || query.query === '' ? {} : { query: query.query }),
        ...(query.caseSensitive === true ? { case_sensitive: true } : {}),
        ...(query.wholeWord === true ? { whole_word: true } : {}),
        ...(query.instances === undefined || query.instances.length === 0
          ? {}
          : { 'instances[]': [...query.instances] }),
      },
    },
  })

  return {
    logs: (data?.data ?? []).map((entry) => fromEntry(entry)),
    // An empty cursor is how the API says the page was the last one.
    cursor: data?.meta?.cursor || null,
  }
}
