import { readLine, readSeries } from '../core/metrics.js'
import type { FieldPath } from './define-model.js'
import type { CacheMetrics } from './types.js'

/**
 * Hand-rolled, for `environment-metrics.ts`'s reason. Hits and misses and throughput arrive as
 * several lines; size and bandwidth as one each, whatever the spec says (see `API-NOTES.md`).
 */

const FIELDS = [
  'period',
  'availablePeriods',
  'hitsAndMisses',
  'throughput',
  'size',
  'bandwidthUsage',
] as const satisfies readonly FieldPath<CacheMetrics>[]

export const CacheMetricsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (metrics: CacheMetrics): CacheMetrics => metrics,
}

export const fromResponse = (
  body: {
    data?: Record<string, unknown>
    meta?: { period?: string; available_periods?: string[] }
  },
  name: string,
): CacheMetrics => ({
  period: body.meta?.period ?? '',
  availablePeriods: body.meta?.available_periods ?? [],
  hitsAndMisses: readSeries(body.data?.['hits_and_misses']),
  throughput: readSeries(body.data?.['throughput']),
  // Both summaries are called `total`: for size it is the latest point, for bandwidth the
  // calendar month so far.
  size: readLine(body.data?.['size'], name, 'total'),
  bandwidthUsage: readLine(body.data?.['bandwidth_usage'], name, 'total'),
})
