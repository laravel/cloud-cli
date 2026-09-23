import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { PERIOD_FLAG, periodQuery, showMetrics } from '../../core/metrics.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { EnvironmentMetricsModel, fromResponse } from '../../models/environment-metrics.js'

export default class EnvironmentMetrics extends CloudCommand {
  static override description = "View an environment's CPU, memory, traffic and scaling"

  static override aliases = ['env:metrics']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:metrics',
    'environment:metrics production --period=7d',
  )

  static override flags = { ...PERIOD_FLAG }

  static override jsonModel = EnvironmentMetricsModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentMetrics)
    const { ui, client, context } = await this.begin('Environment Metrics', flags)

    const query = periodQuery(flags.period)
    const environment = await resolveEnvironment(context, args.environment)

    const metrics = await ui.spin('Fetching metrics...', async () => {
      const { data } = await client.GET('/environments/{environment}/metrics', {
        params: { path: { environment: environment.id }, query },
      })

      return fromResponse(data ?? {})
    })

    this.emitJsonAndExit(metrics)

    // A series per instance for CPU, memory and replicas; per status class for responses; and
    // active, idle and the limit for web workers.
    showMetrics(
      ui,
      [
        {
          view: { title: 'CPU', unit: 'ratio', summary: 'average', scale: 'shared' },
          series: metrics.cpuUsage,
        },
        {
          view: { title: 'Memory', unit: 'ratio', summary: 'average', scale: 'shared' },
          series: metrics.memoryUsage,
        },
        {
          view: { title: 'HTTP responses', unit: 'count', summary: 'total', scale: 'row' },
          series: metrics.httpResponseCount,
        },
        {
          view: { title: 'Replicas', unit: 'count', summary: 'average', scale: 'shared' },
          series: metrics.replicaCount,
        },
        {
          view: { title: 'Web workers', unit: 'count', summary: 'average', scale: 'shared' },
          series: metrics.webWorkersCount,
        },
      ],
      metrics.period,
    )
  }
}
