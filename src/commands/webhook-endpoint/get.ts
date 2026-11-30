import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { timestamp } from '../../core/format.js'
import { resolveWebhookEndpoint } from '../../core/resolve-webhook-endpoint.js'
import {
  WebhookEndpointModel,
  webhookEventLabel,
  webhookOutcomeLabel,
} from '../../models/webhook-endpoint.js'

export default class WebhookEndpointGet extends CloudCommand {
  static override description = 'Get webhook endpoint details'

  static override args = {
    webhookEndpoint: Args.string({ description: 'The webhook endpoint ID or URL' }),
  }

  static override examples = cli(
    'webhook-endpoint:get',
    'webhook-endpoint:get https://example.com/hooks/cloud --json',
  )

  static override jsonModel = WebhookEndpointModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointGet)
    const { ui, context } = await this.begin('Webhook Endpoint Details', flags)

    const endpoint = await resolveWebhookEndpoint(context, args.webhookEndpoint, {
      announce: false,
    })

    this.respond(endpoint)

    ui.details([
      { label: 'URL', value: endpoint.url },
      { label: 'ID', value: endpoint.id },
      { label: 'Events', value: endpoint.events.map(webhookEventLabel) },
      { label: 'Enabled', value: endpoint.enabled ? 'Yes' : 'No' },
      { label: 'Last Delivery', value: timestamp(endpoint.lastDeliveryAt) },
      {
        label: 'Last Outcome',
        value: endpoint.lastOutcome === null ? null : webhookOutcomeLabel(endpoint.lastOutcome),
      },
      { label: 'Created At', value: timestamp(endpoint.createdAt) },
    ])
  }
}
