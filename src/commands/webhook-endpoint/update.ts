import { Args, Flags } from '@oclif/core'
import { booleanFlag, cli, isTrue } from '@laravel/baton/oclif'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveWebhookEndpoint, subscribableEvents } from '../../core/resolve-webhook-endpoint.js'
import type { WebhookEndpoint } from '../../models/types.js'
import { WEBHOOK_EVENTS, WebhookEndpointModel } from '../../models/webhook-endpoint.js'
import type { Ui } from '../../ui/headless.js'

type UpdateWebhookEndpoint = RequestBody<'/webhook-endpoints/{webhookEndpoint}', 'patch'>

type Value = string | readonly string[] | boolean

/** Everything this command can change, in the order it offers them. */
type Field = {
  key: keyof UpdateWebhookEndpoint
  /** A noun, for the multiselect and the change report. */
  label: string
  /** Defaults to the key with underscores as dashes, as the form does. */
  flag?: string
  /** In the shape a flag carries it, so the change report reads old and new alike. */
  was: (endpoint: WebhookEndpoint) => string
  ask: (ui: Ui, endpoint: WebhookEndpoint, current: Value | undefined) => Promise<Value>
  parse?: (raw: string) => Value
  /** Writes the answer into the request; `body[field.key]` cannot be typed through a union key. */
  write: (body: UpdateWebhookEndpoint, value: Value) => void
}

const FIELDS: readonly Field[] = [
  {
    key: 'url',
    label: 'URL',
    was: (endpoint) => endpoint.url,
    ask: (ui, endpoint, current) =>
      ui.text({
        label: 'URL',
        defaultValue: typeof current === 'string' ? current : endpoint.url,
        required: true,
      }),
    write: (body, value) => {
      body.url = String(value)
    },
  },
  {
    key: 'events',
    label: 'Events',
    flag: 'event',
    was: (endpoint) => endpoint.events.join(', '),
    ask: async (ui, endpoint, current) => [
      ...(await ui.multiselect({
        label: 'Events',
        options: WEBHOOK_EVENTS.map((event) => ({ value: event.value, label: event.label })),
        defaultValues: Array.isArray(current) ? current : endpoint.events,
        required: true,
      })),
    ],
    write: (body, value) => {
      body.events = subscribableEvents(Array.isArray(value) ? value : [String(value)])
    },
  },
  {
    key: 'enabled',
    label: 'Enabled',
    was: (endpoint) => (endpoint.enabled ? 'true' : 'false'),
    ask: (ui, endpoint, current) =>
      ui.confirm({
        label: 'Send events to this endpoint?',
        defaultValue: typeof current === 'boolean' ? current : endpoint.enabled,
      }),
    parse: isTrue,
    write: (body, value) => {
      body.enabled = value === true
    },
  },
]

const flagFor = (field: Field): string => field.flag ?? field.key.replaceAll('_', '-')

export default class WebhookEndpointUpdate extends CloudCommand {
  static override description = 'Update a webhook endpoint'

  static override args = {
    webhookEndpoint: Args.string({ description: 'The webhook endpoint ID or URL' }),
  }

  static override examples = cli(
    'webhook-endpoint:update',
    'webhook-endpoint:update https://example.com/hooks/cloud --event=deployment.failed',
    'webhook-endpoint:update https://example.com/hooks/cloud --enabled=false',
  )

  static override flags = {
    url: Flags.string({ description: 'The HTTPS URL that receives the events' }),
    event: Flags.string({
      description: `An event to send (${WEBHOOK_EVENTS.map((event) => event.value).join(', ')}); repeat for several. Replaces the current events`,
      multiple: true,
    }),
    enabled: booleanFlag({ description: 'Whether Cloud sends events to the endpoint' }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = WebhookEndpointModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebhookEndpointUpdate)
    const { ui, client, context } = await this.begin('Update Webhook Endpoint', flags)
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const endpoint = await resolveWebhookEndpoint(context, args.webhookEndpoint)
    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[flagFor(field)]

      if (typeof passed === 'string') {
        ui.change(field.label, field.was(endpoint), passed)
      }

      if (Array.isArray(passed)) {
        ui.change(field.label, field.was(endpoint), passed.join(', '))
      }
    }

    await this.confirmUpdate(ui, 'webhook endpoint', fromFlags)

    const updated = await form.submit(async () => {
      const body: UpdateWebhookEndpoint = {}

      for (const field of changing) {
        const value = await form.field<Value>(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) => field.ask(ui, endpoint, current),
          ...(field.parse === undefined ? {} : { parse: field.parse }),
        })

        field.write(body, value)
      }

      return ui.spin('Updating webhook endpoint...', async () => {
        const { data } = await client.PATCH('/webhook-endpoints/{webhookEndpoint}', {
          params: { path: { webhookEndpoint: endpoint.id } },
          body,
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the updated webhook endpoint.')
        }

        return WebhookEndpointModel.fromResource(data.data)
      })
    })

    this.respond(updated)

    ui.success(`Webhook endpoint \`${updated.url}\` updated.`)
  }
}
