import { Flags } from '@oclif/core'
import { oneOf } from '../../api/requests.js'
import { modelGatewayPeriodValues as PERIODS } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { filterValue } from '../../core/list-filters.js'
import { showMetrics } from '../../core/metrics.js'
import { announceOrganization } from '../../core/resolvers.js'
import { fromResponse, ModelGatewayMetricsModel } from '../../models/model-gateway-metrics.js'
import { cli } from '@laravel/baton/oclif'

export default class ModelGatewayMetrics extends CloudCommand {
  static override description =
    "View requests, tokens and cost across the organization's Model gateway keys"

  static override examples = cli('model-gateway:metrics', 'model-gateway:metrics --period=7d')

  static override flags = {
    period: Flags.string({
      description: `How far back to look (${PERIODS.join(', ')}). Defaults to 24h`,
    }),
  }

  static override jsonModel = ModelGatewayMetricsModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayMetrics)
    const { ui, client, context } = await this.begin('Model Gateway Metrics', flags)

    const period = oneOf(PERIODS, filterValue('period', flags.period, PERIODS))

    await announceOrganization(context)

    const metrics = await ui.spin('Fetching metrics...', async () => {
      const { data } = await client.GET('/model-gateway/metrics', {
        params: { query: period === undefined ? {} : { period } },
      })

      return fromResponse(data ?? {})
    })

    this.respond(metrics)

    showMetrics(
      ui,
      [
        {
          view: { title: 'Requests', unit: 'count', summary: 'total', scale: 'row' },
          series: metrics.requests,
        },
        {
          view: { title: 'Tokens', unit: 'count', summary: 'total', scale: 'row' },
          series: metrics.tokens,
        },
        {
          view: { title: 'Cost', unit: 'dollars', summary: 'total', scale: 'row' },
          series: metrics.cost,
        },
      ],
      metrics.period,
    )
  }
}
