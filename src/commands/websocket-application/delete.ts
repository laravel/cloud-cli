import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveWebsocketApplication } from '../../core/resolve-websocket.js'

export default class WebsocketApplicationDelete extends CloudCommand {
  static override description = 'Delete a WebSocket application'

  static override aliases = ['ws-app:delete']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli(
    'websocket-application:delete',
    'websocket-application:delete --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationDelete)
    const { ui, client, context } = await this.begin('Delete WebSocket Application', flags)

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
