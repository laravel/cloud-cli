import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { PERIOD_FLAG, periodQuery, showMetrics, websocketCharts } from '../../core/metrics.js'
import { resolveWebsocketApplication } from '../../core/resolve-websocket.js'
import {
  fromResponse,
  WebsocketApplicationMetricsModel,
} from '../../models/websocket-application-metrics.js'

export default class WebsocketApplicationMetrics extends CloudCommand {
  static override description = "View a WebSocket application's connections and message rate"

  static override aliases = ['ws-app:metrics']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli(
    'websocket-application:metrics',
    'websocket-application:metrics my-app --period=7d',
  )

  static override flags = { ...PERIOD_FLAG }

  static override jsonModel = WebsocketApplicationMetricsModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationMetrics)
    const { ui, client, context } = await this.begin('WebSocket Application Metrics', flags)

    const query = periodQuery(flags.period)
    const application = await resolveWebsocketApplication(context, args.application)

    const metrics = await ui.spin('Fetching metrics...', async () => {
      const { data } = await client.GET('/websocket-applications/{websocketApplication}/metrics', {
        params: { path: { websocketApplication: application.id }, query },
      })

      return fromResponse(data ?? {}, application.name)
    })

    this.emitJsonAndExit(metrics)

    showMetrics(ui, websocketCharts(metrics), metrics.period)
  }
}
