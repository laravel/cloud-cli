import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveGatewayModel } from '../../core/resolve-model-gateway.js'
import { GatewayModelModel } from '../../models/gateway-model.js'
import type { GatewayModelPricing } from '../../models/types.js'
import { cli } from '@laravel/baton/oclif'

const tokens = (count: number | null): string | null =>
  count === null ? null : count.toLocaleString('en-US')

/** Kept as the API's decimal string: a sub-cent rate would lose digits as a number. */
const perMillion = (rate: string | null): string | null =>
  rate === null ? null : `$${rate} per 1M tokens`

function pricingRows(
  pricing: GatewayModelPricing | null,
): { label: string; value: string | null }[] {
  if (pricing === null) {
    return [{ label: 'Pricing', value: null }]
  }

  const longContext = pricing.longContext

  return [
    { label: 'Input Price', value: perMillion(pricing.input) },
    { label: 'Output Price', value: perMillion(pricing.output) },
    { label: 'Cache Read Price', value: perMillion(pricing.cacheRead) },
    { label: 'Cache Write Price (5m)', value: perMillion(pricing.cacheWrite5m) },
    { label: 'Cache Write Price (1h)', value: perMillion(pricing.cacheWrite1h) },
    {
      label: 'Long Context Price',
      value:
        longContext === null
          ? null
          : `Over ${tokens(longContext.above)} tokens: $${longContext.input} input, $${longContext.output} output per 1M tokens`,
    },
  ]
}

export default class ModelGatewayModelGet extends CloudCommand {
  static override description =
    'Get a Model gateway model, with the ID and endpoint to call it with'

  static override args = {
    model: Args.string({ description: 'The model ID or name, e.g. openai/gpt-oss-120b' }),
  }

  static override examples = cli(
    'model-gateway-model:get',
    'model-gateway-model:get openai/gpt-oss-120b --json',
  )

  static override jsonModel = GatewayModelModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ModelGatewayModelGet)
    const { ui, context } = await this.begin('Model Gateway Model Details', flags)

    const model = await resolveGatewayModel(context, args.model, { announce: false })

    this.respond(model)

    ui.details([
      { label: 'Name', value: model.name },
      { label: 'ID', value: model.id },
      { label: 'Provider', value: model.providerLabel },
      { label: 'Type', value: model.type },
      { label: 'Format', value: model.format },
      { label: 'Endpoint', value: model.endpoint },
      { label: 'Aliases', value: model.aliases.join(', ') || null },
      { label: 'Context Window', value: tokens(model.contextWindow) },
      { label: 'Max Output Tokens', value: tokens(model.maxOutputTokens) },
      ...pricingRows(model.pricing),
      { label: 'Retention', value: model.retentionLabel },
      { label: 'Description', value: model.description },
      { label: 'Info', value: model.infoUrl },
      { label: 'Terms', value: model.termsUrl },
    ])
  }
}
