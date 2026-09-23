import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { PERIOD_FLAG, periodQuery, showMetrics, websocketCharts } from '../../core/metrics.js'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import {
  fromResponse,
  WebsocketClusterMetricsModel,
} from '../../models/websocket-cluster-metrics.js'

export default class WebsocketClusterMetrics extends CloudCommand {
  static override description = "View a WebSocket cluster's connections and message rate"

  static override aliases = ['ws-cluster:metrics']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = cli(
    'websocket-cluster:metrics',
    'websocket-cluster:metrics my-cluster --period=7d',
  )

  static override flags = { ...PERIOD_FLAG }

  static override jsonModel = WebsocketClusterMetricsModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterMetrics)
    const { ui, client, context } = await this.begin('WebSocket Cluster Metrics', flags)

    const query = periodQuery(flags.period)
    const cluster = await resolveWebsocketCluster(context, args.cluster)

    const metrics = await ui.spin('Fetching metrics...', async () => {
      const { data } = await client.GET('/websocket-servers/{websocketServer}/metrics', {
        params: { path: { websocketServer: cluster.id }, query },
      })

      return fromResponse(data ?? {}, cluster.name)
    })

    this.emitJsonAndExit(metrics)

    showMetrics(ui, websocketCharts(metrics), metrics.period)
  }
}
