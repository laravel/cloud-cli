import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import {
  fetchWebhookDeliveries,
  resolveWebhookEndpoint,
  WEBHOOK_DELIVERY_COLUMNS,
} from '../../core/resolve-webhook-endpoint.js'
import { WebhookDeliveryModel } from '../../models/webhook-delivery.js'

export default class WebhookEndpointDeliveries extends CloudCommand {
  static override description =
    'List the last 50 deliveries to a webhook endpoint, newest first, with each request and response'

  static override args = {
    webhookEndpoint: Args.string({ description: 'The webhook endpoint ID or URL' }),
  }

  static override examples = cli(
    'webhook-endpoint:deliveries',
    'webhook-endpoint:deliveries https://example.com/hooks/cloud --json --fields=id,outcome,response.statusCode,error',
  )

  static override flags = { ...listFlags }

  static override jsonModel = WebhookDeliveryModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointDeliveries)
    const { ui, context } = await this.begin('Webhook Deliveries', flags)

    const endpoint = await resolveWebhookEndpoint(context, args.webhookEndpoint)

    // No `opens`: there is no command for one delivery, so the table is the outcome. The request
    // and response bodies are in `--json`.
    await this.browse(ui, (page) => fetchWebhookDeliveries(context, endpoint.id, page), {
      label: 'Webhook delivery',
      fetching: 'Fetching webhook deliveries...',
      empty: 'No webhook deliveries found.',
      id: (delivery) => delivery.id,
      columns: WEBHOOK_DELIVERY_COLUMNS,
    })
  }
}
