import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'

export default class WebsocketClusterStop extends CloudCommand {
  static override description =
    'Stop a WebSocket cluster, so its applications stop accepting connections'

  static override aliases = ['ws-cluster:stop']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = cli(
    'websocket-cluster:stop',
    'websocket-cluster:stop storefront-ws --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterStop)
    const { ui, client, context } = await this.begin('Stop WebSocket Cluster', flags)

    const cluster = await resolveWebsocketCluster(context, args.cluster)

    // Destructive rather than a plain confirm: every application on the cluster drops its
    // connections until someone starts it again.
    await this.confirmDestructive(ui, `Stop WebSocket cluster \`${cluster.name}\`?`)

    // Re-fetched: the endpoint takes no `include`, and the model reads the cluster's applications.
    const stopped = await ui.spin('Stopping WebSocket cluster...', async () => {
      await client.POST('/websocket-servers/{websocketServer}/stop', {
        params: { path: { websocketServer: cluster.id } },
      })

      return resolveWebsocketCluster({ client, ui, interactive: false }, cluster.id, {
        announce: false,
      })
    })

    this.respond(stopped)

    ui.success(`WebSocket cluster \`${stopped.name}\` stopped.`)
  }
}
