import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { fetchWebsocketClusters, WEBSOCKET_CLUSTER_COLUMNS } from '../../core/resolve-websocket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'

export default class WebsocketClusterList extends CloudCommand {
  static override description = 'List WebSocket clusters'

  static override aliases = ['ws-cluster:list']

  static override examples = cli('websocket-cluster:list', 'websocket-cluster:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = WebsocketClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(WebsocketClusterList)
    const { ui, context } = await this.begin('WebSocket Clusters', flags)

    await announceOrganization(context)

    await this.browse(ui, (page) => fetchWebsocketClusters(context, page), {
      label: 'WebSocket cluster',
      fetching: 'Fetching WebSocket clusters...',
      empty: 'No WebSocket clusters found.',
      id: (cluster) => cluster.id,
      columns: WEBSOCKET_CLUSTER_COLUMNS,
      opens: 'websocket-cluster:get',
    })
  }
}
