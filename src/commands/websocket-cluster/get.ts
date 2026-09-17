import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'
import { timestamp } from '../../core/format.js'

export default class WebsocketClusterGet extends CloudCommand {
  static override description = 'Get WebSocket cluster details'

  static override aliases = ['ws-cluster:get']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> websocket-cluster:get',
    '<%= config.bin %> websocket-cluster:get my-cluster --json',
  ]

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('WebSocket Cluster Details')

    const client = await this.client(ui)

    const cluster = await resolveWebsocketCluster(
      { client, ui, interactive: this.isInteractive },
      args.cluster,
      { announce: false },
    )

    this.emitJsonAndExit(cluster)

    ui.dataList([
      ['Name', cluster.name],
      ['ID', cluster.id],
      ['Region', cluster.region],
      ['Status', cluster.status],
      ['Type', cluster.type],
      ['Hostname', cluster.hostname],
      ['Max Connections', cluster.maxConnections],
      ['Created At', timestamp(cluster.createdAt)],
    ])
  }
}
