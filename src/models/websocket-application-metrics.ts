import type { FieldPath } from './define-model.js'
import type { WebsocketApplicationMetrics } from './types.js'

export { fromResponse } from './websocket-cluster-metrics.js'

const FIELDS = [
  'period',
  'availablePeriods',
  'connectionCount',
  'messageRate',
] as const satisfies readonly FieldPath<WebsocketApplicationMetrics>[]

export const WebsocketApplicationMetricsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (metrics: WebsocketApplicationMetrics): WebsocketApplicationMetrics => metrics,
}
