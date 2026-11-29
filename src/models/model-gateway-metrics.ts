import { readLine } from '../core/metrics.js'
import type { FieldPath } from './define-model.js'
import type { ModelGatewayMetrics } from './types.js'

/**
 * Hand-rolled: each metric is one line, `{ total, data: [{ x, y: [n] }] }`, across the whole
 * organization, so it is named after the organization's gateway rather than a resource.
 */

const FIELDS = [
  'period',
  'availablePeriods',
  'requests',
  'tokens',
  'cost',
] as const satisfies readonly FieldPath<ModelGatewayMetrics>[]

export const ModelGatewayMetricsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (metrics: ModelGatewayMetrics): ModelGatewayMetrics => metrics,
}

const LINE = 'All keys'

/** The gateway wraps each point's value in a one-element array; `readLine` takes it bare. */
function unwrap(wire: unknown): unknown {
  if (typeof wire !== 'object' || wire === null) {
    return wire
  }

  const { data } = wire as Record<string, unknown>

  if (!Array.isArray(data)) {
    return wire
  }

  return {
    ...wire,
    data: data.map((point: unknown) => {
      const { x, y } = (point ?? {}) as { x?: unknown; y?: unknown }

      return { x, y: Array.isArray(y) ? y[0] : y }
    }),
  }
}

export const fromResponse = (body: {
  data?: Record<string, unknown>
  meta?: { period?: string; available_periods?: string[] }
}): ModelGatewayMetrics => ({
  period: body.meta?.period ?? '',
  availablePeriods: body.meta?.available_periods ?? [],
  requests: readLine(unwrap(body.data?.['requests']), LINE, 'total'),
  tokens: readLine(unwrap(body.data?.['tokens']), LINE, 'total'),
  cost: readLine(unwrap(body.data?.['cost']), LINE, 'total'),
})
