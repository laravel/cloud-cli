import type { components } from '../api/schema.js'
import type { AnyModel } from './define-model.js'
import type { ManagedQueueFailedJob } from './types.js'

/**
 * The one resource the spec does not pin a `type` on, so it is not in `AnyResource` and cannot go
 * through `defineModel`. Everything a model is used for — `--fields`, masking — is declared here
 * by hand instead, and the mapper types against the schema component directly.
 */

type Resource = components['schemas']['ManagedQueueFailedJobResource']

const FIELDS = [
  'id',
  'name',
  'queue',
  'failedAt',
  'startedAt',
  'attempts',
  'exception',
  'retriedAt',
  'retryReservedUntil',
] as const

export const ManagedQueueFailedJobModel: AnyModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (job) => job,
}

export const failedJobFromResource = (resource: Resource): ManagedQueueFailedJob => ({
  id: resource.id,
  name: resource.attributes?.name ?? '',
  queue: resource.attributes?.queue ?? '',
  failedAt: resource.attributes?.failed_at ?? null,
  startedAt: resource.attributes?.started_at ?? null,
  attempts: resource.attributes?.attempts ?? null,
  exception: resource.attributes?.exception ?? null,
  retriedAt: resource.attributes?.retried_at ?? null,
  retryReservedUntil: resource.attributes?.retry_reserved_until ?? null,
})
