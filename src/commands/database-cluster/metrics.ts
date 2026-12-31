import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import type { MetricView } from '../../core/metrics.js'
import { PERIOD_FLAG, periodQuery, showMetrics } from '../../core/metrics.js'
import type { MetricSeries } from '../../models/types.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseClusterMetricsModel, fromResponse } from '../../models/database-cluster-metrics.js'

export default class DatabaseClusterMetrics extends CloudCommand {
  static override description = "View a database cluster's CPU, compute, memory and storage"

  static override aliases = ['db-cluster:metrics']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli(
    'database-cluster:metrics',
    'database-cluster:metrics my-cluster --period=7d',
  )

  static override flags = { ...PERIOD_FLAG }

  static override jsonModel = DatabaseClusterMetricsModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterMetrics)
    const { ui, client, context } = await this.begin('Database Cluster Metrics', flags)

    const query = periodQuery(flags.period)
    const cluster = await resolveDatabaseCluster(context, args.cluster)

    const metrics = await ui.spin('Fetching metrics...', async () => {
      const { data } = await client.GET('/databases/clusters/{database}/metrics', {
        params: { path: { database: cluster.id }, query },
      })

      return fromResponse(data ?? {}, cluster.name)
    })

    this.respond(metrics)

    const charts: { view: MetricView; series: MetricSeries | null }[] = [
      {
        view: { title: 'CPU', unit: 'ratio', summary: 'average', scale: 'row' },
        series: metrics.cpuUsage,
      },
      {
        view: { title: 'Compute', unit: 'hours', summary: 'total', scale: 'row' },
        series: metrics.computeHours,
      },
      {
        view: { title: 'Memory', unit: 'memory', summary: 'current', scale: 'row' },
        series: metrics.memoryUsage,
      },
      {
        view: { title: 'Writes', unit: 'storage', summary: 'total', scale: 'row' },
        series: metrics.writes,
      },
      {
        view: {
          title: 'Storage',
          unit: cluster.type === 'neon_serverless_postgres' ? 'storage' : 'binaryStorage',
          summary: 'current',
          scale: 'row',
        },
        series: metrics.storageUsage,
      },
    ]

    // Only AWS RDS measures connections, so the chart is left off rather than "Unavailable".
    if (metrics.connections !== null) {
      charts.push({
        view: { title: 'Connections', unit: 'count', summary: 'current', scale: 'row' },
        series: metrics.connections,
      })
    }

    showMetrics(ui, charts, metrics.period)
  }
}
