import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { PERIOD_FLAG, periodQuery, showMetrics } from '../../core/metrics.js'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheMetricsModel, fromResponse } from '../../models/cache-metrics.js'

/**
 * Mirrored from `CACHE_TYPES_WITHOUT_BANDWIDTH` in Cloud's `CacheMetricsCard.jsx`. Cloud sends a
 * bandwidth series for these too, and it means nothing, so the dashboard hides it. Only the
 * drawing follows this; `--json` carries the series either way.
 */
const WITHOUT_BANDWIDTH: readonly string[] = [
  'laravel_valkey',
  'aws_elasticache_redis',
  'aws_elasticache_valkey',
]

export default class CacheMetrics extends CloudCommand {
  static override description = "View a cache's throughput, hit rate, storage and bandwidth"

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = cli('cache:metrics', 'cache:metrics my-cache --period=7d')

  static override flags = { ...PERIOD_FLAG }

  static override jsonModel = CacheMetricsModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheMetrics)
    const { ui, client, context } = await this.begin('Cache Metrics', flags)

    const query = periodQuery(flags.period)
    const cache = await resolveCache(context, args.cache)

    const metrics = await ui.spin('Fetching metrics...', async () => {
      const { data } = await client.GET('/caches/{cache}/metrics', {
        params: { path: { cache: cache.id }, query },
      })

      return fromResponse(data ?? {}, cache.name)
    })

    this.respond(metrics)

    showMetrics(
      ui,
      [
        {
          view: { title: 'Throughput', unit: 'perSecond', summary: 'average', scale: 'shared' },
          series: metrics.throughput,
        },
        {
          view: {
            title: 'Hits and misses',
            unit: 'perSecond',
            summary: 'average',
            scale: 'shared',
          },
          series: metrics.hitsAndMisses,
        },
        {
          view: {
            title: 'Storage',
            unit: cache.type === 'upstash_redis' ? 'storage' : 'binaryStorage',
            summary: 'current',
            scale: 'row',
          },
          series: metrics.size,
        },
        ...(WITHOUT_BANDWIDTH.includes(cache.type)
          ? []
          : [
              {
                view: {
                  title: 'Bandwidth',
                  unit: 'storage',
                  summary: 'month',
                  scale: 'row',
                } as const,
                series: metrics.bandwidthUsage,
              },
            ]),
      ],
      metrics.period,
    )
  }
}
