import { Args, Flags } from '@oclif/core'
import { writeWarningJson } from '@laravel/baton/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveWebhookEndpoint } from '../../core/resolve-webhook-endpoint.js'
import { MASKED_SECRET_WARNING, showSecret } from '../../core/webhook-secret.js'
import { WebhookEndpointModel } from '../../models/webhook-endpoint.js'

export default class WebhookEndpointRotateSecret extends CloudCommand {
  static override description =
    'Generate a new signing secret for a webhook endpoint (the old one stops working at once)'

  static override args = {
    webhookEndpoint: Args.string({ description: 'The webhook endpoint ID or URL' }),
  }

  static override examples = cli(
    'webhook-endpoint:rotate-secret',
    'webhook-endpoint:rotate-secret https://example.com/hooks/cloud --force --show-sensitive --json',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = WebhookEndpointModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointRotateSecret)
    const { ui, client, context } = await this.begin('Rotate Webhook Endpoint Secret', flags)

    const endpoint = await resolveWebhookEndpoint(context, args.webhookEndpoint)

    // Destructive rather than a plain confirm: there is no grace period, so every delivery after
    // this fails verification until the receiver has the new secret.
    if (flags.force !== true) {
      ui.warning(
        'The current signing secret stops working right away. Deliveries fail verification until the receiver has the new one.',
      )
    }

    await this.confirmDestructive(
      ui,
      `Rotate the signing secret of webhook endpoint \`${endpoint.url}\`?`,
    )

    const rotated = await ui.spin('Rotating signing secret...', async () => {
      const { data } = await client.POST('/webhook-endpoints/{webhookEndpoint}/secret', {
        params: { path: { webhookEndpoint: endpoint.id } },
      })

      if (data === undefined) {
        throw new CloudError('Laravel Cloud did not return the new signing secret.')
      }

      return WebhookEndpointModel.fromResource(data.data)
    })

    if (this.jsonEnabled() && flags['show-sensitive'] !== true) {
      writeWarningJson(MASKED_SECRET_WARNING)
    }

    this.respond(rotated)

    ui.success(`Signing secret of webhook endpoint \`${rotated.url}\` rotated.`)

    showSecret(ui, rotated)
  }
}
