import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import { originsFrom } from '../../core/websocket.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'

export default class WebsocketApplicationCreate extends CloudCommand {
  static override description = 'Create a WebSocket application'

  static override aliases = ['ws-app:create']

  static override args = {
    cluster: Args.string({ description: 'The WebSocket cluster ID or name' }),
  }

  static override examples = cli(
    'websocket-application:create',
    'websocket-application:create main --name=chat',
  )

  static override flags = {
    name: Flags.string({ description: 'Application name' }),
    'ping-interval': Flags.string({
      description: 'Seconds between pings from the server to each client',
    }),
    'activity-timeout': Flags.string({
      description: 'Seconds to wait for a message before closing a connection',
    }),
    'allowed-origins': Flags.string({
      description:
        'Origins allowed to connect, comma-separated (https://example.com). * allows all',
    }),
  }

  static override jsonModel = WebsocketApplicationModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationCreate)
    const { ui, client, context } = await this.begin('Create WebSocket Application', flags)

    const form = this.form(ui, { flags, args })

    const cluster = await resolveWebsocketCluster(context, args.cluster)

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
        fallback: () => '',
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
        fallback: () => 60,
        parse: Number,
      })

      const activityTimeout = await form.field<number>('activity_timeout', {
        prompt: async (current) =>
          (await ui.number({
            label: 'Activity timeout',
            defaultValue: current ?? 30,
            min: 30,
            max: 60,
            required: true,
          })) ?? 30,
        fallback: () => 30,
        parse: Number,
      })

      const allowed = originsFrom(origins)

      return ui.spin('Creating WebSocket application...', async () => {
        const { data } = await client.POST('/websocket-servers/{websocketServer}/applications', {
          params: { path: { websocketServer: cluster.id } },
          body: {
            name,
            ping_interval: pingInterval,
            activity_timeout: activityTimeout,
            ...(allowed.length === 0 ? {} : { allowed_origins: allowed }),
          },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created application.')
        }

        return WebsocketApplicationModel.fromResource(data.data)
      })
    })

    this.respond(application)

    ui.success(`WebSocket application \`${application.name}\` created.`)
  }
}
