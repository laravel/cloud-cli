import { Args, Flags } from '@oclif/core'
import { writeWarningJson } from '@laravel/baton/core'
import { cli } from '@laravel/baton/oclif'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { subscribableEvents } from '../../core/resolve-webhook-endpoint.js'
import { MASKED_SECRET_WARNING, showSecret } from '../../core/webhook-secret.js'
import {
  WEBHOOK_EVENTS,
  WebhookEndpointModel,
  webhookEventLabel,
} from '../../models/webhook-endpoint.js'

type CreateWebhookEndpoint = RequestBody<'/environments/{environment}/webhook-endpoints', 'post'>

export default class WebhookEndpointCreate extends CloudCommand {
  static override description =
    'Create a webhook endpoint for deployment events (its signing secret is shown only once)'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'webhook-endpoint:create',
    'webhook-endpoint:create production --url=https://example.com/hooks/cloud --event=deployment.live --event=deployment.failed',
  )

  static override flags = {
    url: Flags.string({ description: 'The HTTPS URL that receives the events' }),
    event: Flags.string({
      description: `An event to send (${WEBHOOK_EVENTS.map((event) => event.value).join(', ')}); repeat for several`,
      multiple: true,
    }),
    disabled: Flags.boolean({ description: 'Create the endpoint without sending it anything yet' }),
  }

  static override jsonModel = WebhookEndpointModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointCreate)
    const { ui, client, context } = await this.begin('Create Webhook Endpoint', flags)
    const form = this.form(ui, { flags, args })

    const environment = await resolveEnvironment(context, args.environment)

    const endpoint = await form.submit(async () => {
      const url = await form.field<string>('url', {
        prompt: (current) => ui.text({ label: 'URL', defaultValue: current ?? '', required: true }),
      })

      const events = await form.field<string[]>('events', {
        flag: 'event',
        prompt: async (current) => [
          ...(await ui.multiselect({
            label: 'Events',
            options: WEBHOOK_EVENTS.map((event) => ({ value: event.value, label: event.label })),
            defaultValues: current ?? [],
            required: true,
          })),
        ],
      })

      const body: CreateWebhookEndpoint = {
        url,
        events: subscribableEvents(events),
        ...(flags.disabled === true ? { enabled: false } : {}),
      }

      return ui.spin('Creating webhook endpoint...', async () => {
        const { data } = await client.POST('/environments/{environment}/webhook-endpoints', {
          params: { path: { environment: environment.id } },
          body,
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created webhook endpoint.')
        }

        return WebhookEndpointModel.fromResource(data.data)
      })
    })

    if (this.jsonEnabled() && flags['show-sensitive'] !== true) {
      writeWarningJson(MASKED_SECRET_WARNING)
    }

    this.respond(endpoint)

    ui.success(`Webhook endpoint \`${endpoint.url}\` created.`)

    showSecret(ui, endpoint, [
      { label: 'Events', value: endpoint.events.map(webhookEventLabel) },
      { label: 'Enabled', value: endpoint.enabled ? 'Yes' : 'No' },
    ])
  }
}
