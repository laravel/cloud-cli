import { CloudCommand } from '../../core/cloud-command.js'
import { fetchCredits, autoTopUpLabel } from '../../core/model-gateway-credits.js'
import { announceOrganization } from '../../core/resolvers.js'
import { dollars, ModelGatewayCreditsModel } from '../../models/model-gateway-credits.js'
import { cli } from '@laravel/baton/oclif'
import { cloud } from '../../core/laravel-cli.js'

export default class ModelGatewayCredits extends CloudCommand {
  static override description = "View the organization's prepaid Model gateway credits"

  static override examples = cli('model-gateway:credits', 'model-gateway:credits --json')

  static override jsonModel = ModelGatewayCreditsModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayCredits)
    const { ui, context } = await this.begin('Model Gateway Credits', flags)

    await announceOrganization(context)

    const credits = await ui.spin('Fetching credits...', () => fetchCredits(context))

    this.respond(credits)

    ui.details([
      { label: 'Balance', value: dollars(credits.balanceCents) },
      { label: 'Automatic Top-Up', value: autoTopUpLabel(credits) },
    ])

    if (credits.balanceCents <= 0) {
      ui.warning(
        `The gateway rejects requests until you top up. Run \`${cloud()} model-gateway:top-up\`.`,
      )
    }
  }
}
