import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveWebhookEndpoint } from '../../core/resolve-webhook-endpoint.js'

export default class WebhookEndpointDelete extends CloudCommand {
  static override description = 'Delete a webhook endpoint'

  static override args = {
    webhookEndpoint: Args.string({ description: 'The webhook endpoint ID or URL' }),
  }

  static override examples = cli(
    'webhook-endpoint:delete',
    'webhook-endpoint:delete https://example.com/hooks/cloud --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointDelete)
    const { ui, client, context } = await this.begin('Delete Webhook Endpoint', flags)

    const endpoint = await resolveWebhookEndpoint(context, args.webhookEndpoint)

    await this.destroy(
      ui,
      {
        confirm: `Delete webhook endpoint \`${endpoint.url}\`?`,
        spinner: 'Deleting webhook endpoint...',
        json: 'Webhook endpoint deleted.',
        done: `Webhook endpoint \`${endpoint.url}\` deleted.`,
      },
      async () => {
        await client.DELETE('/webhook-endpoints/{webhookEndpoint}', {
          params: { path: { webhookEndpoint: endpoint.id } },
        })
      },
    )
  }
}
