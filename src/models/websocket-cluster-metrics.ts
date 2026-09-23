import { readLine } from '../core/metrics.js'
import type { FieldPath } from './define-model.js'
import type { WebsocketClusterMetrics } from './types.js'

/**
 * Hand-rolled, for `environment-metrics.ts`'s reason. Both metrics arrive as one line, whatever
 * the spec says (see `API-NOTES.md`). An application's metrics are the same two, so
 * `websocket-application-metrics.ts` reads them with this.
 */

const FIELDS = [
  'period',
  'availablePeriods',
  'connectionCount',
  'messageRate',
] as const satisfies readonly FieldPath<WebsocketClusterMetrics>[]

export const WebsocketClusterMetricsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (metrics: WebsocketClusterMetrics): WebsocketClusterMetrics => metrics,
}

export const fromResponse = (
  body: {
    data?: Record<string, unknown>
    meta?: { period?: string; available_periods?: string[] }
  },
  name: string,
): WebsocketClusterMetrics => ({
  period: body.meta?.period ?? '',
  availablePeriods: body.meta?.available_periods ?? [],
  connectionCount: readLine(body.data?.['connection_count'], name, 'current'),
  messageRate: readLine(body.data?.['message_rate'], name, 'average'),
})
