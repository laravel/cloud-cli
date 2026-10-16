import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/nib/oclif'
import type { Form } from '@laravel/nib/core'
import { resolveWebsocketApplication } from '../../core/resolve-websocket.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'
import type { WebsocketApplication } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

const ORIGINS_HINT =
  'Origins that are allowed to connect to the application, separated by new lines, prefixed with the protocol (https://)'

const FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'allowed_origins', label: 'Allowed origins' },
  { key: 'ping_interval', label: 'Ping interval' },
  { key: 'activity_timeout', label: 'Activity timeout' },
] as const

type Body = RequestBody<'/websocket-applications/{websocketApplication}', 'patch'>

export default class WebsocketApplicationUpdate extends CloudCommand {
  static override description = 'Update a WebSocket application'

  static override aliases = ['ws-app:update']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli(
    'websocket-application:update',
    'websocket-application:update --name=new-name',
  )

  static override flags = {
    name: Flags.string({ description: 'Application name' }),
    'allowed-origins': Flags.string({
      description:
        'Origins allowed to connect, comma-separated (https://example.com); empty clears them',
    }),
    'ping-interval': Flags.string({ description: 'Ping interval in seconds (1-60)' }),
    'activity-timeout': Flags.string({ description: 'Activity timeout in seconds (1-60)' }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = WebsocketApplicationModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationUpdate)
    const { ui, context } = await this.begin('Update WebSocket Application', flags)
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const application = await resolveWebsocketApplication(context, args.application)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    if (flags.name !== undefined) {
      ui.change('Name', application.name, flags.name)
    }

    if (flags['allowed-origins'] !== undefined) {
      ui.change(
        'Allowed origins',
        application.allowedOrigins.join(', '),
        originsFrom(flags['allowed-origins']).join(', '),
      )
    }

    if (flags['ping-interval'] !== undefined) {
      ui.change('Ping interval', String(application.pingInterval), flags['ping-interval'])
    }

    if (flags['activity-timeout'] !== undefined) {
      ui.change('Activity timeout', String(application.activityTimeout), flags['activity-timeout'])
    }

    await this.confirmUpdate(ui, 'websocket application', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        await write(form, ui, application, field.key, body)
      }

      return ui.spin('Updating WebSocket application...', () =>
        update(context, application.id, body),
      )
    })

    this.respond(updated)

    ui.success(`WebSocket application \`${updated.name}\` updated.`)
  }
}

async function write(
  form: Form,
  ui: Ui,
  application: WebsocketApplication,
  key: (typeof FIELDS)[number]['key'],
  body: Body,
): Promise<void> {
  if (key === 'name') {
    body.name = await form.field<string>('name', {
      prompt: (current) =>
        ui.text({
          label: 'Application name',
          defaultValue: current ?? application.name,
          required: true,
        }),
    })

    return
  }

  if (key === 'allowed_origins') {
    body.allowed_origins = originsFrom(
      await form.field<string>('allowed_origins', {
        prompt: (current) =>
          ui.textarea({
            label: 'Allowed origins',
            defaultValue: current ?? application.allowedOrigins.join('\n'),
            hint: ORIGINS_HINT,
          }),
      }),
    )

    return
  }

  const label = key === 'ping_interval' ? 'Ping interval' : 'Activity timeout'
  const was = key === 'ping_interval' ? application.pingInterval : application.activityTimeout

  body[key] = await form.field<number>(key, {
    prompt: async (current) =>
      (await ui.number({ label, defaultValue: current ?? was, min: 1, max: 60, required: true })) ??
      was,
    parse: Number,
  })
}

/** The prompt puts one origin per line and the flag separates them with commas. */
const originsFrom = (value: string): string[] =>
  value.split(/[\s,]+/).filter((origin) => origin !== '')

async function update(
  context: ResolverContext,
  id: string,
  body: Body,
): Promise<WebsocketApplication> {
  await context.client.PATCH('/websocket-applications/{websocketApplication}', {
    params: { path: { websocketApplication: id } },
    body,
  })

  return resolveWebsocketApplication(context, id, { announce: false })
}
