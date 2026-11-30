import { deploymentHasFailed, deploymentIsFinished } from '../models/deployment.js'
import { fromResponse as metricsFromResponse } from '../models/environment-metrics.js'
import type { Application, Deployment, Environment, MetricSeries } from '../models/types.js'
import { fetchDeployments } from './resolve-deployment.js'
import { fetchApplications, type ResolverContext } from './resolvers.js'
import { latest } from './watchtower.js'

/**
 * The organization as weather, for `daydream`.
 *
 * Every cloud is an environment, and its weather is read off state the API already has: a deploy
 * in progress drizzles, a failed one storms, a sleeping environment dozes and a stopped one fades.
 * Nothing here is invented, so the screensaver doubles as a glance at the organization.
 *
 * An environment that has scaled to zero still reports `running`; only its replica count says it
 * is asleep, so those environments cost a metrics request as well.
 */

export type Weather = 'clear' | 'drizzle' | 'storm' | 'asleep' | 'stopped'

export type Cloud = {
  environmentId: string
  application: string
  environment: string
  weather: Weather
  /** 0, 1 or 2: how many replicas' worth of cloud to draw. */
  size: number
}

/**
 * More than this and the sky is a fog bank, and each one costs a request or two per refresh.
 * Production-looking environments are kept first, since they are the ones anyone is watching.
 */
const MOST = 24

export function weatherOf(
  environment: Environment,
  newest: Deployment | null,
  replicas: number | null,
): Weather {
  if (newest !== null && deploymentHasFailed(newest)) {
    return 'storm'
  }

  if (
    environment.statusEnum === 'deploying' ||
    (newest !== null && !deploymentIsFinished(newest))
  ) {
    return 'drizzle'
  }

  if (environment.statusEnum === 'hibernating' || replicas === 0) {
    return 'asleep'
  }

  if (environment.statusEnum === 'stopped') {
    return 'stopped'
  }

  return 'clear'
}

/** An environment the API sent without its instances gets the middle cloud, not the smallest. */
const sizeOf = (environment: Environment): number =>
  environment.instances === null ? 1 : Math.min(2, Math.max(0, environment.instances.length - 1))

/** Production first, then by name, so a cut keeps the environments that matter. */
const byImportance = (
  a: { application: Application; environment: Environment },
  b: { application: Application; environment: Environment },
): number =>
  Number(b.environment.id === b.application.defaultEnvironmentId) -
    Number(a.environment.id === a.application.defaultEnvironmentId) ||
  a.application.name.localeCompare(b.application.name) ||
  a.environment.name.localeCompare(b.environment.name)

export async function readSky(context: ResolverContext): Promise<Cloud[]> {
  // First page on purpose: a hundred applications is already more sky than a terminal holds.
  const { items: applications } = await fetchApplications(context.client)

  const pairs = applications
    .flatMap((application) =>
      application.environments.map((environment) => ({ application, environment })),
    )
    .sort(byImportance)
    .slice(0, MOST)

  return Promise.all(
    pairs.map(async ({ application, environment }) => {
      const [newest, replicas] = await Promise.all([
        latestDeployment(context, environment.id),
        runningReplicas(context, environment),
      ])

      return {
        environmentId: environment.id,
        application: application.name,
        environment: environment.name,
        weather: weatherOf(environment, newest, replicas),
        size: sizeOf(environment),
      }
    }),
  )
}

/** First page on purpose: the API sends newest first, and only the newest says what the weather is. */
async function latestDeployment(
  context: ResolverContext,
  environmentId: string,
): Promise<Deployment | null> {
  const { items } = await fetchDeployments(context, environmentId)

  return items[0] ?? null
}

/**
 * Replicas running across the environment's instances now, or null when it can't scale to zero
 * and so can't be asleep. A worker that sleeps with the app drops to zero with it, so the
 * environment is asleep only when every line is at zero.
 */
async function runningReplicas(
  context: ResolverContext,
  environment: Environment,
): Promise<number | null> {
  if (!environment.usesHibernation || environment.statusEnum !== 'running') {
    return null
  }

  const { data } = await context.client.GET('/environments/{environment}/metrics', {
    params: { path: { environment: environment.id }, query: { period: '1h' } },
  })

  return total(metricsFromResponse(data ?? {}).replicaCount)
}

function total(series: MetricSeries | null): number | null {
  if (series === null || series.labels.length === 0) {
    return null
  }

  const counts = series.labels.map((label) => latest(series, label))

  return counts.includes(null) ? null : counts.reduce<number>((sum, count) => sum + (count ?? 0), 0)
}
