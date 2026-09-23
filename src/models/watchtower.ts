import type { FieldPath } from './define-model.js'
import type { Watchtower } from './types.js'

/** Hand-rolled: not a resource at all, but what `summarize` in `core/watchtower.ts` works out. */

const FIELDS = [
  'application',
  'environment',
  'window',
  'traffic',
  'busiestPaths',
  'slowestPaths',
  'capacity',
  'deployment',
  'spend',
  'events',
  'metricsPeriod',
] as const satisfies readonly FieldPath<Watchtower>[]

export const WatchtowerModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (watchtower: Watchtower): Watchtower => watchtower,
}
