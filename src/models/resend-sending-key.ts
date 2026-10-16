import type { paths } from '../api/schema.js'
import type { FieldPath } from './define-model.js'
import type { ResendSendingKey } from './types.js'

/**
 * Hand-rolled rather than a `defineModel`, for `environment-log.ts`'s reason: the endpoint is not
 * JSON:API. `GET /environments/{environment}/resend/keys` answers with bare `{id, name,
 * environment_count}` objects — no resource type, no attributes.
 */

const FIELDS = [
  'id',
  'name',
  'environmentCount',
] as const satisfies readonly FieldPath<ResendSendingKey>[]

type WireKey =
  paths['/environments/{environment}/resend/keys']['get']['responses'][200]['content']['application/json']['data'][number]

export const ResendSendingKeyModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (key: ResendSendingKey): ResendSendingKey => key,
  fromWire: (key: WireKey): ResendSendingKey => ({
    id: key.id,
    name: key.name,
    environmentCount: key.environment_count,
  }),
}
