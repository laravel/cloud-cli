import { Args } from '@oclif/core'
import { pairs } from '@laravel/baton/callout'
import { EXIT_CODES } from '@laravel/baton/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import {
  deliveryDuration,
  deliveryStatus,
  resolveWebhookEndpoint,
} from '../../core/resolve-webhook-endpoint.js'
import type { WebhookDelivery } from '../../models/types.js'
import { WebhookDeliveryModel } from '../../models/webhook-delivery.js'
import { webhookEventLabel, webhookOutcomeLabel } from '../../models/webhook-endpoint.js'

export default class WebhookEndpointTest extends CloudCommand {
  static override description = 'Send a test ping to a webhook endpoint and show how it answered'

  static override args = {
    webhookEndpoint: Args.string({ description: 'The webhook endpoint ID or URL' }),
  }

  static override examples = cli(
    'webhook-endpoint:test',
    'webhook-endpoint:test https://example.com/hooks/cloud --json',
  )

  static override jsonModel = WebhookDeliveryModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointTest)
    const { ui, client, context } = await this.begin('Test Webhook Endpoint', flags)

    const endpoint = await resolveWebhookEndpoint(context, args.webhookEndpoint)

    const delivery = await ui.spin('Sending test delivery...', async () => {
      const { data } = await client.POST('/webhook-endpoints/{webhookEndpoint}/test', {
        params: { path: { webhookEndpoint: endpoint.id } },
      })

      if (data === undefined) {
        throw new CloudError('Laravel Cloud did not return the test delivery.')
      }

      return WebhookDeliveryModel.fromResource(data.data)
    })

    // As `command:run` does: the command finished, what it ran did not, so a script reading the
    // exit code learns the endpoint is not answering. Cloud does not retry a test, so a pending
    // one has not failed yet.
    const failed = delivery.outcome === 'failed' || delivery.outcome === 'blocked'
    const exitCode = failed ? EXIT_CODES.failure : EXIT_CODES.success

    this.respond(delivery, exitCode)

    ui.callout(
      `Test delivery ${webhookOutcomeLabel(delivery.outcome).toLowerCase()}`,
      [
        pairs({
          Event: webhookEventLabel(delivery.event),
          Outcome: webhookOutcomeLabel(delivery.outcome),
          Status: deliveryStatus(delivery),
          Duration: deliveryDuration(delivery) ?? '—',
          ...(delivery.error === null ? {} : { Error: delivery.error }),
        }),
      ],
      { type: calloutType(delivery), info: delivery.id },
    )

    if (failed) {
      this.exit(exitCode)
    }
  }
}

function calloutType(delivery: WebhookDelivery): 'success' | 'warning' | 'error' {
  if (delivery.outcome === 'succeeded') {
    return 'success'
  }

  return delivery.outcome === 'pending' ? 'warning' : 'error'
}
