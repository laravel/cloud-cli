import { relationshipId, resolveIncluded } from '../api/jsonapi.js'
import type { Model } from './define-model.js'
import { defineModel } from './define-model.js'
import { EnvironmentModel } from './environment.js'
import { undeclaredString } from './read.js'
import type { Deployment, DeploymentStatus } from './types.js'

// Annotated explicitly: these three models reference each other, and without a type here
// TypeScript cannot infer through the cycle.
/**
 * Port of `DeploymentStatus::label()`, which titles the enum's *case name* rather than its value:
 * `DEPLOYMENT_SUCCEEDED` reads as "Deployment succeeded". The value is dotted, so the dot is what
 * stands in for the underscore here.
 */
export const deploymentStatusLabel = (status: string): string => {
  const words = status.replaceAll('.', ' ').replaceAll('_', ' ').toLowerCase()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const DeploymentModel: Model<Deployment, 'deployments'> = defineModel<Deployment>()({
  resourceType: 'deployments',
  fields: [
    'id',
    'status',
    'commitHash',
    'commitMessage',
    'commitAuthor',
    'startedAt',
    'finishedAt',
    'createdAt',
    'updatedAt',
    'failureReason',
    'branchName',
    'phpMajorVersion',
    'buildCommand',
    'nodeVersion',
    'usesOctane',
    'usesHibernation',
    'environment',
    'initiatorId',
  ],
  defaultIncludes: [],
  mask: (deployment, reveal) => ({
    ...deployment,
    environment: deployment.environment
      ? EnvironmentModel.mask(deployment.environment, reveal)
      : null,
  }),
  fromResource: (resource, included) => {
    const attributes = resource.attributes
    const relationships = resource.relationships

    // `Deployment::createFromResponse` prefers a nested `commit` object and falls back to the flat
    // `commit_*` attributes. Only the flat form is in the spec, so read the object defensively.
    const commit = (attributes as { commit?: Record<string, unknown> } | undefined)?.commit
    const fromCommit = (key: string): string | null => undeclaredString(commit, key)

    return {
      id: resource.id,
      status: (attributes?.status ?? 'pending') as DeploymentStatus,
      commitHash: fromCommit('hash') ?? attributes?.commit_hash ?? null,
      commitMessage: fromCommit('message') ?? attributes?.commit_message ?? null,
      commitAuthor: fromCommit('author') ?? attributes?.commit_author ?? null,
      startedAt: attributes?.started_at ?? null,
      finishedAt: attributes?.finished_at ?? null,
      createdAt: undeclaredString(attributes, 'created_at'),
      updatedAt: undeclaredString(attributes, 'updated_at'),
      failureReason: attributes?.failure_reason ?? null,
      branchName: attributes?.branch_name ?? '',
      phpMajorVersion: attributes?.php_major_version ?? '',
      buildCommand: attributes?.build_command ?? null,
      nodeVersion: attributes?.node_version ?? null,
      usesOctane: attributes?.uses_octane ?? false,
      usesHibernation: attributes?.uses_hibernation ?? false,
      environment: (() => {
        const environment = resolveIncluded(included, relationships?.environment, 'environments')

        return environment ? EnvironmentModel.fromResource(environment, included) : null
      })(),
      initiatorId: relationshipId(relationships?.initiator),
    }
  },
})

/**
 * The label a monitor shows, which is the plain one with a `!` once nothing more will happen.
 * Port of `DeploymentStatus::monitorLabel()`.
 */
export const deploymentMonitorLabel = (status: DeploymentStatus): string =>
  `${deploymentStatusLabel(status)}${FINISHED.has(status) ? '!' : ''}`

/** Succeeded, failed or cancelled — `DeploymentStatus::isFinished()`. */
const FINISHED = new Set<DeploymentStatus>([
  'build.succeeded',
  'build.failed',
  'deployment.succeeded',
  'deployment.failed',
  'cancelled',
  'failed',
])

/**
 * Whether the deployment has stopped moving.
 *
 * `build.succeeded` is in the set on purpose, and it is not obvious: the PHP's `isFinished()` is
 * `succeeded() || failed() || wasCancelled()`, which does **not** include it, while
 * `monitorLabel()` gives it the exclamation mark. Only the monitor's punctuation treats it as an
 * ending; the loop keeps polling, because the deployment half is still to come.
 */
export const deploymentIsFinished = (deployment: Deployment): boolean =>
  deployment.status === 'deployment.succeeded' ||
  deploymentHasFailed(deployment) ||
  deployment.status === 'cancelled'

export const deploymentHasFailed = (deployment: Deployment): boolean =>
  deployment.status === 'deployment.failed' || deployment.status === 'build.failed'

/** Seconds from `startedAt` to `finishedAt`, or to now while it is still running. */
export function deploymentSeconds(deployment: Deployment, now: Date = new Date()): number {
  if (deployment.startedAt === null) {
    return 0
  }

  const started = Date.parse(deployment.startedAt)
  const ended = deployment.finishedAt === null ? now.getTime() : Date.parse(deployment.finishedAt)

  return Number.isFinite(started) && Number.isFinite(ended) ? (ended - started) / 1000 : 0
}
