import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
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

    this.respond(cluster)

    ui.details([
      { label: 'Name', value: cluster.name },
      { label: 'ID', value: cluster.id },
      { label: 'Region', value: cluster.region },
      { label: 'Status', value: cluster.status },
      { label: 'Type', value: cluster.type },
      { label: 'Hostname', value: cluster.hostname },
      { label: 'Max Connections', value: cluster.maxConnections },
      { label: 'Created At', value: timestamp(cluster.createdAt) },
    ])
  }
}
