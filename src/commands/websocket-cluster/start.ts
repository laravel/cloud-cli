import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'

export default class WebsocketClusterStart extends CloudCommand {
  static override description = 'Start a stopped WebSocket cluster'

  static override aliases = ['ws-cluster:start']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = cli(
    'websocket-cluster:start',
    'websocket-cluster:start storefront-ws --json',
  )

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterStart)
    const { ui, client, context } = await this.begin('Start WebSocket Cluster', flags)

    const cluster = await resolveWebsocketCluster(context, args.cluster)

    // Re-fetched: the endpoint takes no `include`, and the model reads the cluster's applications.
    const started = await ui.spin('Starting WebSocket cluster...', async () => {
      await client.POST('/websocket-servers/{websocketServer}/start', {
        params: { path: { websocketServer: cluster.id } },
      })

      return resolveWebsocketCluster({ client, ui, interactive: false }, cluster.id, {
        announce: false,
      })
    })

    this.respond(started)

    ui.success(`WebSocket cluster \`${started.name}\` started.`)
  }
}
