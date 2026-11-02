import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { fetchWebsocketClusters, WEBSOCKET_CLUSTER_COLUMNS } from '../../core/resolve-websocket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import {
  cloudRegionValues,
  websocketServerStatusValues,
  websocketServerTypeValues,
} from '../../api/schema.js'

export default class WebsocketClusterList extends CloudCommand {
  static override description = 'List WebSocket clusters'

  static override aliases = ['ws-cluster:list']

  static override examples = cli('websocket-cluster:list', 'websocket-cluster:list --json')

  static override flags = {
    ...listFlags,
    type: filterFlag('type', websocketServerTypeValues),
    region: filterFlag('region', cloudRegionValues),
    status: filterFlag('status', websocketServerStatusValues),
  }

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { flags } = await this.parse(WebsocketClusterList)
    const { ui, context } = await this.begin('WebSocket Clusters', flags)

    const filters = {
      type: filterValue('type', flags.type, websocketServerTypeValues),
      region: filterValue('region', flags.region, cloudRegionValues),
      status: filterValue('status', flags.status, websocketServerStatusValues),
    }

    await announceOrganization(context)

    await this.browse(ui, (page) => fetchWebsocketClusters(context, page, filters), {
      label: 'WebSocket cluster',
      fetching: 'Fetching WebSocket clusters...',
      empty: 'No WebSocket clusters found.',
      id: (cluster) => cluster.id,
      columns: WEBSOCKET_CLUSTER_COLUMNS,
      opens: 'websocket-cluster:get',
    })
  }
}
