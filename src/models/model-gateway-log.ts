import type { FieldPath } from './define-model.js'
import type { ModelGatewayLog } from './types.js'

/** Hand-rolled: the gateway's request log is plain JSON, not JSON:API. */

const FIELDS = [
  'id',
  'createdAt',
  'model',
  'modelName',
  'modelProvider',
  'keyId',
  'path',
  'statusCode',
  'error',
  'success',
  'clientCancelled',
  'durationMs',
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'cost',
] as const satisfies readonly FieldPath<ModelGatewayLog>[]

export const ModelGatewayLogModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (log: ModelGatewayLog): ModelGatewayLog => log,
}

export const fromWire = (wire: {
  id: string
  created_at: string
  model: string
  model_name: string
  model_provider: string | null
  key_id: string | null
  path: string | null
  status_code: number | null
  error: string | null
  success: boolean
  client_cancelled: boolean
  duration_ms: number
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  cost: number
}): ModelGatewayLog => ({
  id: wire.id,
  createdAt: wire.created_at,
  model: wire.model,
  modelName: wire.model_name,
  modelProvider: wire.model_provider,
  keyId: wire.key_id,
  path: wire.path,
  statusCode: wire.status_code,
  error: wire.error,
  success: wire.success,
  clientCancelled: wire.client_cancelled,
  durationMs: wire.duration_ms,
  inputTokens: wire.input_tokens,
  outputTokens: wire.output_tokens,
  cacheReadTokens: wire.cache_read_tokens,
  cacheWriteTokens: wire.cache_write_tokens,
  cost: wire.cost,
})
