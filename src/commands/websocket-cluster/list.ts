import { CloudCommand } from '../../core/cloud-command.js'
import { fetchWebsocketClusters, WEBSOCKET_CLUSTER_COLUMNS } from '../../core/resolve-websocket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'

export default class WebsocketClusterList extends CloudCommand {
  static override description = 'List WebSocket clusters'

  static override aliases = ['ws-cluster:list']

  static override examples = [
    '<%= config.bin %> websocket-cluster:list',
    '<%= config.bin %> websocket-cluster:list --json',
  ]

  static override jsonModel = WebsocketClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(WebsocketClusterList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('WebSocket Clusters')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    await announceOrganization(context)

    const clusters = await ui.spin('Fetching WebSocket clusters...', () =>
      fetchWebsocketClusters(context),
    )

    this.emitJsonAndExit(clusters)

    if (clusters.length === 0) {
      ui.warning('No WebSocket clusters found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: WEBSOCKET_CLUSTER_COLUMNS.headers,
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'WebSocket cluster' }),
      rows: clusters.map((cluster) => [cluster.id, ...WEBSOCKET_CLUSTER_COLUMNS.row(cluster)]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const cluster = clusters[chosen]

      if (cluster !== undefined) {
        await this.config.runCommand('websocket-cluster:get', [cluster.id])
      }
    }
  }
}
