import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveWebsocketApplication } from '../../core/resolve-websocket.js'

export default class WebsocketApplicationDelete extends CloudCommand {
  static override description = 'Delete a WebSocket application'

  static override aliases = ['ws-app:delete']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> websocket-application:delete',
    '<%= config.bin %> websocket-application:delete --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete WebSocket Application')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const application = await resolveWebsocketApplication(context, args.application)

    await this.destroy(
      ui,
      {
        confirm: `Delete WebSocket application \`${application.name}\`?`,
        spinner: 'Deleting WebSocket application...',
        json: 'WebSocket application deleted.',
        done: `WebSocket application \`${application.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/websocket-applications/{websocketApplication}', {
          params: { path: { websocketApplication: application.id } },
        })
      },
    )
  }
}
