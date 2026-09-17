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

export type LogQuery = {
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
      },
    },
  })

  return {
    logs: (data?.data ?? []).map((entry) => fromEntry(entry)),
    cursor: data?.meta?.cursor ?? null,
  }
}
