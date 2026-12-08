import type { components } from '../api/schema.js'
import type { FieldPath } from './define-model.js'
import type { GatewayModel } from './types.js'

/** Hand-rolled: the catalog is plain JSON, not JSON:API, so there is no resource to map. */

const FIELDS = [
  'id',
  'name',
  'provider',
  'providerLabel',
  'format',
  'endpoint',
  'aliases',
  'contextWindow',
  'maxOutputTokens',
  'description',
  'infoUrl',
  'termsUrl',
  'retentionDays',
  'retentionLabel',
] as const satisfies readonly FieldPath<GatewayModel>[]

export const GatewayModelModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (model: GatewayModel): GatewayModel => model,
}

export const fromWire = (wire: components['schemas']['GatewayModelResource']): GatewayModel => ({
  id: wire.id,
  name: wire.name,
  provider: wire.provider,
  providerLabel: wire.provider_label,
  format: wire.format,
  endpoint: wire.endpoint,
  aliases: wire.aliases,
  contextWindow: wire.context_window,
  maxOutputTokens: wire.max_output_tokens,
  description: wire.description,
  infoUrl: wire.info_url,
  termsUrl: wire.terms_url,
  retentionDays: wire.retention_days,
  retentionLabel: wire.retention_label,
})
