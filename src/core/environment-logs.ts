import type { operations } from '../api/schema.js'
import { fromEntry } from '../models/environment-log.js'
import type { EnvironmentLog } from '../models/types.js'
import type { ResolverContext } from './resolvers.js'

/**
 * Reading an environment's logs.
 *
 * **Tailing follows the cursor, not a moving window.** Re-asking for a whole `from`/`to` window
 * and then setting `from = to` for the next pass makes every boundary a chance to see a line twice
 * or miss one — the API decides what `from` and `to` are inclusive of, and nothing here knows. The
 * response carries `meta.cursor` for exactly this, so the first call establishes the window and
 * every call after it hands the cursor back.
 */

export type LogPage = {
  logs: EnvironmentLog[]
  /** What to send next time. Absent when the API did not give one. */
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
    cursor: data?.meta?.cursor ?? null,
  }
}
