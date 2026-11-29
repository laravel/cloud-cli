import type { components } from '../api/schema.js'
import type { FieldPath } from './define-model.js'
import type { ModelGatewayCredits } from './types.js'

/** Hand-rolled: credits belong to the organization and come back as plain JSON. */

const FIELDS = [
  'balanceCents',
  'autoTopUp',
  'minimumTopUpCents',
  'minimumThresholdCents',
] as const satisfies readonly FieldPath<ModelGatewayCredits>[]

export const ModelGatewayCreditsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (credits: ModelGatewayCredits): ModelGatewayCredits => credits,
}

export const fromWire = (
  wire: components['schemas']['ModelGatewayCreditsResource'],
): ModelGatewayCredits => ({
  balanceCents: wire.balance_cents,
  autoTopUp:
    wire.auto_top_up === null
      ? null
      : {
          thresholdCents: wire.auto_top_up.threshold_cents,
          amountCents: wire.auto_top_up.amount_cents,
        },
  minimumTopUpCents: wire.minimum_top_up_cents,
  minimumThresholdCents: wire.minimum_threshold_cents,
})

/** `1234` → `$12.34`. Credits are bought and shown in dollars; the API counts cents. */
export const dollars = (cents: number): string =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
