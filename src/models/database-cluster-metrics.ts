import { readLine } from '../core/metrics.js'
import type { FieldPath } from './define-model.js'
import type { DatabaseClusterMetrics } from './types.js'

/**
 * Hand-rolled, for `environment-metrics.ts`'s reason. Every metric arrives as one line, whatever
 * the spec says, and each carries a different summary beside it.
 *
 * `replica_lag` is left out: the public route never names a replica, so Cloud always sends `[]`.
 * `connections` is measured only on AWS RDS; every other cluster sends `[]`, read as null.
 */

const FIELDS = [
  'period',
  'availablePeriods',
  'cpuUsage',
  'computeHours',
  'memoryUsage',
  'writes',
  'storageUsage',
  'connections',
] as const satisfies readonly FieldPath<DatabaseClusterMetrics>[]

export const DatabaseClusterMetricsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (metrics: DatabaseClusterMetrics): DatabaseClusterMetrics => metrics,
}

export const fromResponse = (
  body: {
    data?: Record<string, unknown>
    meta?: { period?: string; available_periods?: string[] }
  },
  name: string,
): DatabaseClusterMetrics => ({
  period: body.meta?.period ?? '',
  availablePeriods: body.meta?.available_periods ?? [],
  cpuUsage: readLine(body.data?.['cpu_usage'], name, 'average'),
  computeHours: readLine(body.data?.['compute_hours'], name, 'total'),
  memoryUsage: readLine(body.data?.['memory_usage'], name, 'current'),
  writes: readLine(body.data?.['writes'], name, 'total'),
  storageUsage: readLine(body.data?.['storage_usage'], name, 'current'),
  connections: readLine(body.data?.['connections'], name, 'current'),
})
