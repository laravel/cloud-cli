import type { components } from '../api/schema.js'
import type { FieldPath } from './define-model.js'
import type { GatewayModel, GatewayModelRates } from './types.js'

/** Hand-rolled: the catalog is plain JSON, not JSON:API, so there is no resource to map. */

const FIELDS = [
  'id',
  'name',
  'provider',
  'providerLabel',
  'type',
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
  'pricing',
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
  type: wire.type,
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
  pricing:
    wire.pricing === null
      ? null
      : {
          ...rates(wire.pricing),
          longContext:
            wire.pricing.long_context === null
              ? null
              : { above: wire.pricing.long_context.above, ...rates(wire.pricing.long_context) },
        },
})

type WireRates = Omit<
  NonNullable<components['schemas']['GatewayModelResource']['pricing']>,
  'long_context'
>

const rates = (wire: WireRates): GatewayModelRates => ({
  input: wire.input,
  output: wire.output,
  cacheRead: wire.cache_read,
  cacheWrite5m: wire.cache_write_5m,
  cacheWrite1h: wire.cache_write_1h,
})
