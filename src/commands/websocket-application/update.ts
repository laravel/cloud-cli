import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import type { Form } from '../../core/form.js'
import { resolveWebsocketApplication } from '../../core/resolve-websocket.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'
import type { WebsocketApplication } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

const ORIGINS_HINT =
  'Origins that are allowed to connect to the application, separated by new lines, prefixed with the protocol (https://)'

/**
 * Only `name` has a flag; the rest are reached through the multiselect, as in the PHP.
 *
 * One departure: the PHP asks for the origins, ping interval and activity timeout and then builds
 * a request that carries only the name, so those three answers are thrown away. They are sent
 * here.
 */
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

  static override examples = [
    '<%= config.bin %> websocket-application:update',
    '<%= config.bin %> websocket-application:update --name=new-name',
  ]

  static override flags = {
    name: Flags.string({ description: 'Application name' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = WebsocketApplicationModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating WebSocket Application')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const application = await resolveWebsocketApplication(context, args.application)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    if (typeof flags.name === 'string') {
      this.reportChange(ui, 'Name', application.name, flags.name)
    }

    await this.confirmUpdate(ui, 'websocket application', fromFlags)

    const updated = await form.submit(async () => {
      // The API takes the name on every update, so the current one is resent when it is unchanged.
      const body: Record<string, unknown> = { name: application.name }

      for (const field of changing) {
        body[field.key] = await ask(form, ui, application, field.key)
      }

      return ui.spin('Updating WebSocket application...', () =>
        update(context, application.id, body),
      )
    })

    this.emitJsonAndExit(updated)

    ui.success(`WebSocket application updated: ${updated.name}`)
    ui.outro()
  }
}

function ask(form: Form, ui: Ui, application: WebsocketApplication, key: string): Promise<unknown> {
  if (key === 'name') {
    return form.field<string>('name', {
      prompt: (current) =>
        ui.text({
          label: 'Application name',
          defaultValue: current ?? application.name,
          required: true,
        }),
    })
  }

  if (key === 'allowed_origins') {
    return form
      .field<string>('allowed_origins', {
        prompt: (current) =>
          ui.textarea({
            label: 'Allowed origins',
            defaultValue: current ?? application.allowedOrigins.join('\n'),
            hint: ORIGINS_HINT,
          }),
      })
      .then((origins) =>
        origins
          .split('\n')
          .map((origin) => origin.trim())
          .filter((origin) => origin !== ''),
      )
  }

  const label = key === 'ping_interval' ? 'Ping interval' : 'Activity timeout'
  const was = key === 'ping_interval' ? application.pingInterval : application.activityTimeout

  return form.field<number>(key, {
    prompt: async (current) =>
      (await ui.number({ label, defaultValue: current ?? was, min: 1, max: 60, required: true })) ??
      was,
    parse: Number,
  })
}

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
