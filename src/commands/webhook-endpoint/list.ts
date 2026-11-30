import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import {
  fetchWebhookEndpoints,
  WEBHOOK_ENDPOINT_COLUMNS,
} from '../../core/resolve-webhook-endpoint.js'
import { WebhookEndpointModel } from '../../models/webhook-endpoint.js'

export default class WebhookEndpointList extends CloudCommand {
  static override description = 'List the webhook endpoints of an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'webhook-endpoint:list',
    'webhook-endpoint:list production --json --fields=id,url,events',
  )

  static override flags = { ...listFlags }

  static override jsonModel = WebhookEndpointModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointList)
    const { ui, context } = await this.begin('Webhook Endpoints', flags)

    const environment = await resolveEnvironment(context, args.environment)

    await this.browse(ui, (page) => fetchWebhookEndpoints(context, environment.id, page), {
      label: 'Webhook endpoint',
      fetching: 'Fetching webhook endpoints...',
      empty: 'No webhook endpoints found.',
      id: (endpoint) => endpoint.id,
      columns: WEBHOOK_ENDPOINT_COLUMNS,
      opens: 'webhook-endpoint:get',
    })
  }
}
