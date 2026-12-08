import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveGatewayModel } from '../../core/resolve-model-gateway.js'
import { GatewayModelModel } from '../../models/gateway-model.js'
import { cli } from '@laravel/baton/oclif'

const tokens = (count: number | null): string | null =>
  count === null ? null : count.toLocaleString('en-US')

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
      { label: 'Format', value: model.format },
      { label: 'Endpoint', value: model.endpoint },
      { label: 'Aliases', value: model.aliases.join(', ') || null },
      { label: 'Context Window', value: tokens(model.contextWindow) },
      { label: 'Max Output Tokens', value: tokens(model.maxOutputTokens) },
      { label: 'Retention', value: model.retentionLabel },
      { label: 'Description', value: model.description },
      { label: 'Info', value: model.infoUrl },
      { label: 'Terms', value: model.termsUrl },
    ])
  }
}
