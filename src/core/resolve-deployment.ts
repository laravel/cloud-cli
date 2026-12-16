import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { DeploymentModel } from '../models/deployment.js'
import { failedStep, fromResponse, type FailedStep } from '../models/deployment-logs.js'
import type { Deployment, DeploymentLogs, Environment } from '../models/types.js'
import { CloudError } from './errors.js'
import { dateTime } from './format.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveEnvironment } from './resolve-environment.js'
import type { ResolverContext } from './resolvers.js'
import { cloud } from './laravel-cli.js'

/**
 * A deployment belongs to an environment. There is no name to fall back on and no local config
 * that names one, so it is either given by id or picked from the environment's list.
 */

type Found = { deployment: Deployment; announced: boolean }

export async function resolveDeployment(
  context: ResolverContext,
  identifier?: string,
  options: { environment?: Environment | string | undefined; announce?: boolean } = {},
): Promise<Deployment> {
  const found =
    (identifier === undefined ? null : await fromIdentifier(context, identifier)) ??
    (await fromList(context, options.environment))

  if (found === null) {
    throw new CloudError(
      `Unable to resolve deployment: ${identifier ?? 'Provide a valid deployment ID.'}. Run \`${cloud()} deployment:list --json\` to see available deployments.`,
      { code: 'resource_not_found' },
    )
  }

  if (!found.announced && options.announce !== false) {
    context.ui.value(
      'Deployment',
      found.deployment.id,
      dateTime(found.deployment.startedAt) ?? undefined,
    )
  }

  return found.deployment
}

async function fromIdentifier(context: ResolverContext, identifier: string): Promise<Found | null> {
  if (!identifier.startsWith(ID_PREFIX.deployment)) {
    return null
  }

  const deployment = await context.ui.spin('Fetching deployment...', () =>
    fetchDeployment(context, identifier),
  )

  return deployment === null ? null : { deployment, announced: false }
}

async function fromList(
  context: ResolverContext,
  environment: Environment | string | undefined,
): Promise<Found | null> {
  const owner =
    typeof environment === 'object' && environment !== null
      ? environment
      : await resolveEnvironment(context, environment)

  // The newest page only. They come newest first, a select cannot ask for more, and one older than
  // the last hundred is a deployment someone has the id of.
  const { items: deployments, last } = await context.ui.spin('Fetching deployments...', () =>
    fetchDeployments(context, owner.id),
  )

  const [sole] = deployments

  // Nothing to choose between, and nothing to have named. See `resolve.ts`.
  if (deployments.length === 0) {
    throw new CloudError('No deployments found.', {
      code: 'resource_not_found',
      tone: 'warning',
    })
  }

  if (deployments.length === 1 && last && sole !== undefined) {
    return { deployment: sole, announced: false }
  }

  if (!context.interactive) {
    throw new CloudError('Multiple deployments found. Provide a deployment ID.', {
      code: 'resource_not_found',
    })
  }

  const chosen = await context.ui.select({
    label: 'Deployment',
    options: deployments.map((deployment) => ({
      value: deployment.id,
      label: `${dateTime(deployment.startedAt) ?? '—'} (${(deployment.commitMessage ?? '').slice(0, 10)})`,
    })),
    info: (option) => option?.value,
  })

  const deployment = deployments.find((candidate) => candidate.id === chosen)

  return deployment === undefined ? null : { deployment, announced: true }
}

/** Newest first, the order the API sends them in. */
export type DeploymentFilters = {
  status?: string | undefined
  branch?: string | undefined
  commit?: string | undefined
}

export async function fetchDeployments(
  context: ResolverContext,
  environmentId: string,
  page = 1,
  filters: DeploymentFilters = {},
): Promise<Page<Deployment>> {
  const { data } = await context.client.GET('/environments/{environment}/deployments', {
    params: {
      path: { environment: environmentId },
      query: {
        include: ['environment', 'initiator'],
        ...pageQuery(page),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
        ...(filters.branch === undefined ? {} : { 'filter[branch_name]': filters.branch }),
        ...(filters.commit === undefined ? {} : { 'filter[commit_hash]': filters.commit }),
      },
    },
  })

  return toPage(data, (resource) => DeploymentModel.fromResource(resource, data?.included))
}

/** Null on a 404, so a deployment that has gone reads as absent rather than as a failure. */
export async function fetchDeployment(
  context: ResolverContext,
  id: string,
): Promise<Deployment | null> {
  return nullIfNotFound(async () => {
    const { data } = await context.client.GET('/deployments/{deployment}', {
      params: { path: { deployment: id }, query: { include: ['environment', 'initiator'] } },
    })

    return data === undefined ? null : DeploymentModel.fromResource(data.data, data.included)
  })
}

export async function fetchDeploymentLogs(
  context: ResolverContext,
  id: string,
): Promise<DeploymentLogs> {
  const { data } = await context.client.GET('/deployments/{deployment}/logs', {
    params: { path: { deployment: id } },
  })

  return fromResponse(id, data ?? {})
}

/**
 * The step a failed deployment broke on, for a failure report to show.
 *
 * Null on any error, not only a 404: the deployment has already failed and that is the news, so a
 * log the API cannot hand over — older than a year, a log store that is down — must not replace
 * it with a different failure.
 */
export async function fetchFailedStep(
  context: ResolverContext,
  id: string,
): Promise<FailedStep | null> {
  try {
    return failedStep(await fetchDeploymentLogs(context, id))
  } catch {
    return null
  }
}

export const TAIL_LINES = 30

/** Where a failed build says why, which is nearly always the end. */
export function outputTail(output: string, lines = TAIL_LINES): { text: string; cut: boolean } {
  const all = output.trimEnd().split('\n')

  return { text: all.slice(-lines).join('\n'), cut: all.length > lines }
}
