import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'

export default class WebsocketClusterDelete extends CloudCommand {
  static override description = 'Delete a WebSocket cluster'

  static override aliases = ['ws-cluster:delete']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> websocket-cluster:delete',
    '<%= config.bin %> websocket-cluster:delete --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete WebSocket Cluster')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const cluster = await resolveWebsocketCluster(context, args.cluster)

    await this.destroy(
      ui,
      {
        confirm: `Delete WebSocket cluster \`${cluster.name}\`?`,
        spinner: 'Deleting WebSocket cluster...',
        json: 'WebSocket cluster deleted.',
        done: `WebSocket cluster \`${cluster.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/websocket-servers/{websocketServer}', {
          params: { path: { websocketServer: cluster.id } },
        })
      },
    )
  }
}
