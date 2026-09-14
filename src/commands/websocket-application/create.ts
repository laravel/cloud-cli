import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'

export default class WebsocketApplicationCreate extends CloudCommand {
  static override description = 'Create a WebSocket application'

  static override aliases = ['ws-app:create']

  static override args = {
    cluster: Args.string({ description: 'The WebSocket cluster ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> websocket-application:create',
    '<%= config.bin %> websocket-application:create main --name=chat',
  ]

  static override flags = {
    name: Flags.string({ description: 'Application name' }),
    'ping-interval': Flags.string({ description: 'Ping interval in seconds' }),
    'activity-timeout': Flags.string({ description: 'Activity timeout in seconds' }),
    'allowed-origins': Flags.string({ description: 'Allowed origins (newline-separated)' }),
  }

  static override jsonModel = WebsocketApplicationModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Creating WebSocket Application')

    const form = this.form(ui, { flags, args })

    const cluster = await resolveWebsocketCluster(
      { client, ui, interactive: this.isInteractive },
      args.cluster,
    )

    const application = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Application name', defaultValue: current ?? '', required: true }),
      })

      const origins = await form.field<string>('allowed_origins', {
        prompt: (current) =>
          ui.textarea({
            label: 'Allowed origins',
            defaultValue: current ?? '',
            hint: 'Origins that are allowed to connect to the application, separated by new lines, prefixed with the protocol (https://)',
          }),
      })

      const pingInterval = await form.field<number>('ping_interval', {
        prompt: async (current) =>
          (await ui.number({
            label: 'Ping interval',
            defaultValue: current ?? 60,
            min: 1,
            max: 60,
            required: true,
          })) ?? 60,
        parse: Number,
      })

      const activityTimeout = await form.field<number>('activity_timeout', {
        prompt: async (current) =>
          (await ui.number({
            label: 'Activity timeout',
            defaultValue: current ?? 30,
            min: 1,
            max: 60,
            required: true,
          })) ?? 30,
        parse: Number,
      })

      const allowed = origins
        .split('\n')
        .map((origin) => origin.trim())
        .filter((origin) => origin !== '')

      return ui.spin('Creating WebSocket application...', async () => {
        const { data } = await client.POST('/websocket-servers/{websocketServer}/applications', {
          params: { path: { websocketServer: cluster.id } },
          body: {
            name,
            ping_interval: pingInterval,
            activity_timeout: activityTimeout,
            ...(allowed.length === 0 ? {} : { allowed_origins: allowed }),
          } as never,
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created application.')
        }

        return WebsocketApplicationModel.fromResource(data.data)
      })
    })

    this.emitJsonAndExit(application)

    ui.success(`WebSocket application created: ${application.name}`)
    ui.outro()
  }
}
