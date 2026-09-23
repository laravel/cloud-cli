import { readSeries } from '../core/metrics.js'
import type { FieldPath } from './define-model.js'
import type { EnvironmentMetrics } from './types.js'

/**
 * Hand-rolled, for `environment-log.ts`'s reason: `GET /environments/{environment}/metrics` is not
 * JSON:API. It answers with one object per metric under `data` and the period under `meta`.
 */

const FIELDS = [
  'period',
  'availablePeriods',
  'cpuUsage',
  'memoryUsage',
  'httpResponseCount',
  'replicaCount',
  'webWorkersCount',
] as const satisfies readonly FieldPath<EnvironmentMetrics>[]

export const EnvironmentMetricsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (metrics: EnvironmentMetrics): EnvironmentMetrics => metrics,
}

export const fromResponse = (body: {
  data?: Record<string, unknown>
  meta?: { period?: string; available_periods?: string[] }
}): EnvironmentMetrics => ({
  period: body.meta?.period ?? '',
  availablePeriods: body.meta?.available_periods ?? [],
  cpuUsage: readSeries(body.data?.['cpu_usage']),
  memoryUsage: readSeries(body.data?.['memory_usage']),
  httpResponseCount: readSeries(body.data?.['http_response_count']),
  replicaCount: readSeries(body.data?.['replica_count']),
  webWorkersCount: readSeries(body.data?.['web_workers_count']),
})
