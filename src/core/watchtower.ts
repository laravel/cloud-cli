import { pageQuery, toPage } from '../api/pages.js'
import { deploymentIsFinished } from '../models/deployment.js'
import { fromResponse as metricsFromResponse } from '../models/environment-metrics.js'
import type {
  Application,
  Deployment,
  Environment,
  EnvironmentLog,
  EnvironmentMetrics,
  Instance,
  MetricSeries,
  Watchtower,
} from '../models/types.js'
import { fetchLogs } from './environment-logs.js'
import { periodQuery } from './metrics.js'
import { fetchDeployments } from './resolve-deployment.js'
import { fetchEnvironment } from './resolve-environment.js'
import { fetchInstances } from './resolve-instance.js'
import type { ResolverContext } from './resolvers.js'
import {
  busiestPaths,
  percentile,
  requestsPerSecond,
  slowestPaths,
  statusMix,
  trafficOf,
  type Traffic,
} from './traffic.js'
import { fetchUsage, type Usage } from './usage.js'

/**
 * Everything `watchtower` reads, and how often it reads each of it.
 *
 * Each source has its own clock. The PHP first pass fetched one per tick because its requests
 * blocked the render loop; here a request never blocks a frame, so each simply runs on its own
 * interval and the view repaints whenever one lands.
 */

export type Watch = {
  application: Application
  environment: Environment
  instances: Instance[]
  deployments: Deployment[]
  metrics: EnvironmentMetrics | null
  /** Instance id to how many failed jobs it holds. */
  failedJobs: Record<string, number>
  /**
   * The window as fetched. Traffic is worked out from it at the moment it is needed, so whether
   * health checks count can change without asking for the logs again.
   */
  logs: { entries: EnvironmentLog[]; sampled: boolean } | null
  usage: Usage | null
}

export type WatchOptions = {
  /** Seconds of access logs to work the traffic out from. */
  windowSeconds: number
  includeProbes: boolean
  period: string | undefined
}

/**
 * In fetch order, which matters once: failed jobs are counted per queue, so the instances have to
 * be known first.
 */
export const SOURCES = [
  'environment',
  'instances',
  'deployments',
  'metrics',
  'failedJobs',
  'logs',
  'usage',
] as const

export type Source = (typeof SOURCES)[number]

export const EVERY_MS: Record<Source, number> = {
  environment: 15_000,
  instances: 60_000,
  deployments: 5000,
  metrics: 30_000,
  failedJobs: 30_000,
  logs: 5000,
  usage: 120_000,
}

/** How many pages of logs to walk back before calling the window sampled. */
const LOG_PAGES = 6

/** Enough to fill a tall terminal's events panel, and few enough to read in `--json`. */
const EVENTS = 10

const PATHS = 5

export const emptyWatch = (application: Application, environment: Environment): Watch => ({
  application,
  environment,
  instances: [],
  deployments: [],
  metrics: null,
  failedJobs: {},
  logs: null,
  usage: null,
})

export const queuesOf = (watch: Watch): Instance[] =>
  watch.instances.filter((instance) => instance.type === 'managed_queue')

export const trafficFor = (watch: Watch, includeProbes: boolean): Traffic | null =>
  watch.logs === null
    ? null
    : trafficOf(watch.logs.entries, { includeProbes, sampled: watch.logs.sampled })

/**
 * What one source reads, as the part of the watch it replaces. Given the watch as it stands,
 * because counting failed jobs needs to know which instances are queues.
 */
export async function read(
  context: ResolverContext,
  source: Source,
  watch: Watch,
  options: Omit<WatchOptions, 'includeProbes'>,
): Promise<Partial<Watch>> {
  const environmentId = watch.environment.id

  switch (source) {
    case 'environment': {
      const environment = await fetchEnvironment(context, environmentId)

      return environment === null ? {} : { environment }
    }

    case 'instances':
      return { instances: (await fetchInstances(context, environmentId)).items }

    case 'deployments':
      return { deployments: (await fetchDeployments(context, environmentId)).items.slice(0, 6) }

    case 'metrics': {
      const { data } = await context.client.GET('/environments/{environment}/metrics', {
        params: { path: { environment: environmentId }, query: periodQuery(options.period) },
      })

      return { metrics: metricsFromResponse(data ?? {}) }
    }

    case 'failedJobs':
      return { failedJobs: await countFailedJobs(context, queuesOf(watch)) }

    case 'logs':
      return { logs: await logWindow(context, environmentId, options.windowSeconds) }

    case 'usage':
      return { usage: await fetchUsage(context, 0, null) }
  }
}

/**
 * The count off the paginator's `meta.total`, never by walking the pages — a deep backlog would
 * otherwise cost a page per queue per poll.
 */
async function countFailedJobs(
  context: ResolverContext,
  queues: readonly Instance[],
): Promise<Record<string, number>> {
  const counts = await Promise.all(
    queues.map(async (queue) => {
      const { data } = await context.client.GET('/instances/{instance}/failed-jobs', {
        params: { path: { instance: queue.id }, query: pageQuery(1) },
      })
      const page = toPage(data, (job) => job)

      return [queue.id, page.total ?? page.items.length] as const
    }),
  )

  return Object.fromEntries(counts)
}

/**
 * The last `seconds` of logs.
 *
 * The public route sorts newest first, a hundred to a page, and its cursor is the oldest entry
 * it sent — so the first page is the newest and the cursor walks backwards. That is read from
 * `VictoriaLogProvider` in Cloud; the spec says nothing about it. A walk that stops early loses
 * history, never anything recent.
 */
async function logWindow(
  context: ResolverContext,
  environmentId: string,
  seconds: number,
): Promise<{ entries: EnvironmentLog[]; sampled: boolean }> {
  const to = new Date()
  const from = new Date(to.getTime() - seconds * 1000)
  const logs: EnvironmentLog[] = []
  let cursor: string | undefined

  for (let pages = 1; ; pages += 1) {
    const page = await fetchLogs(context, environmentId, { from, to, cursor })
    const oldest = page.logs[0]

    logs.push(...page.logs)

    if (
      oldest === undefined ||
      Date.parse(oldest.loggedAt) <= from.getTime() ||
      page.cursor === null
    ) {
      return { entries: logs, sampled: false }
    }

    if (pages === LOG_PAGES) {
      return { entries: logs, sampled: true }
    }

    cursor = page.cursor
  }
}

/** A deployment that is running, or failing that the latest one. */
export const headlineDeployment = (watch: Watch): Deployment | null =>
  watch.deployments.find((deployment) => !deploymentIsFinished(deployment)) ??
  watch.deployments[0] ??
  null

export const appInstance = (watch: Watch): Instance | null =>
  watch.instances.find((instance) => instance.type === 'app') ??
  watch.instances.find((instance) => instance.type !== 'managed_queue') ??
  null

/** The most recent reading of one line, skipping the gaps at the end of a series. */
export function latest(series: MetricSeries | null, label: string | number): number | null {
  if (series === null) {
    return null
  }

  const index = typeof label === 'number' ? label : series.labels.indexOf(label)

  if (index === -1) {
    return null
  }

  for (let point = series.data.length - 1; point >= 0; point -= 1) {
    const value = series.data[point]?.y[index]

    if (typeof value === 'number') {
      return value
    }
  }

  return null
}

/**
 * The replicas the app instance is running now. Its line is labeled with the instance's name;
 * the first line stands in when nothing matches, since the app instance is the one that scales.
 */
export function runningReplicas(watch: Watch): number | null {
  const series = watch.metrics?.replicaCount ?? null
  const app = appInstance(watch)

  if (series === null) {
    return null
  }

  return app !== null && series.labels.includes(app.name)
    ? latest(series, app.name)
    : latest(series, 0)
}

/** What `--json` publishes: one look, worked out. */
export function summarize(watch: Watch, options: WatchOptions): Watchtower {
  const traffic = trafficFor(watch, options.includeProbes)
  const app = appInstance(watch)
  const deployment = headlineDeployment(watch)
  const usage = watch.usage
  const workers = watch.metrics?.webWorkersCount ?? null
  const mix = traffic === null ? null : statusMix(traffic)
  const requests = traffic?.requests.length ?? 0

  return {
    application: {
      id: watch.application.id,
      name: watch.application.name,
      region: watch.application.region,
    },
    environment: {
      id: watch.environment.id,
      name: watch.environment.name,
      status: watch.environment.statusEnum,
    },
    window: {
      seconds: options.windowSeconds,
      requests,
      probes: traffic?.probes ?? 0,
      probesIncluded: options.includeProbes,
      sampled: traffic?.sampled ?? false,
      newestLogAt: traffic?.newestAt ?? null,
    },
    traffic: {
      requestsPerSecond: traffic === null ? null : requestsPerSecond(traffic),
      statusMix: mix ?? { ok: 0, redirect: 0, client: 0, server: 0 },
      errorRate: mix === null || requests === 0 ? null : (mix.client + mix.server) / requests,
      p50: traffic === null ? null : percentile(traffic, 0.5),
      p95: traffic === null ? null : percentile(traffic, 0.95),
    },
    busiestPaths: traffic === null ? [] : busiestPaths(traffic, PATHS),
    slowestPaths: traffic === null ? [] : slowestPaths(traffic, PATHS),
    capacity: {
      replicas: runningReplicas(watch),
      maxReplicas: app?.maxReplicas ?? null,
      activeWorkers: latest(workers, 'Active'),
      workerLimit: latest(workers, 'Limit'),
      queues: queuesOf(watch).length,
      failedJobs: Object.values(watch.failedJobs).reduce((sum, count) => sum + count, 0),
    },
    deployment:
      deployment === null
        ? null
        : {
            id: deployment.id,
            status: deployment.status,
            commitHash: deployment.commitHash,
            commitMessage: deployment.commitMessage,
            commitAuthor: deployment.commitAuthor,
            startedAt: deployment.startedAt,
            finishedAt: deployment.finishedAt,
            failureReason: deployment.failureReason,
          },
    spend:
      usage === null
        ? null
        : {
            currency: usage.currency,
            currentSpendCents: usage.currentSpendCents,
            bandwidthPercentage: usage.bandwidth?.usagePercentage ?? null,
            alertRemainingPercentage: usage.alert?.remainingPercentage ?? null,
            creditsRemainingCents:
              usage.credits === null
                ? null
                : Math.max(0, usage.credits.totalCents - usage.credits.usedCents),
          },
    events: (traffic?.events ?? []).slice(0, EVENTS).map((event) => ({
      loggedAt: event.loggedAt,
      level: event.level,
      type: event.type,
      message: event.message,
    })),
    metricsPeriod: watch.metrics?.period || null,
  }
}
