import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'
import { timestamp } from '../../core/format.js'

export default class WebsocketClusterGet extends CloudCommand {
  static override description = 'Get WebSocket cluster details'

  static override aliases = ['ws-cluster:get']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = cli('websocket-cluster:get', 'websocket-cluster:get my-cluster --json')

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterGet)
    const { ui, context } = await this.begin('WebSocket Cluster Details', flags)

    const cluster = await resolveWebsocketCluster(context, args.cluster, { announce: false })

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
