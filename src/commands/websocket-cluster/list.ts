import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchWebsocketClusters, WEBSOCKET_CLUSTER_COLUMNS } from '../../core/resolve-websocket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'

export default class WebsocketClusterList extends CloudCommand {
  static override description = 'List WebSocket clusters'

  static override aliases = ['ws-cluster:list']

  static override examples = cli('websocket-cluster:list', 'websocket-cluster:list --json')

  static override jsonModel = WebsocketClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(WebsocketClusterList)
    const { ui, context } = await this.begin('WebSocket Clusters', flags)

    await announceOrganization(context)

    const clusters = await ui.spin('Fetching WebSocket clusters...', () =>
      fetchWebsocketClusters(context),
    )

    await this.browse(ui, clusters, {
      label: 'WebSocket cluster',
      empty: 'No WebSocket clusters found.',
      id: (cluster) => cluster.id,
      columns: WEBSOCKET_CLUSTER_COLUMNS,
      opens: 'websocket-cluster:get',
    })
  }
}
