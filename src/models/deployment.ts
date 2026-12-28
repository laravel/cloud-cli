import { relationshipId, resolveIncluded } from '../api/jsonapi.js'
import { elapsedSeconds } from '../core/format.js'
import type { Model } from './define-model.js'
import { defineModel } from './define-model.js'
import { EnvironmentModel } from './environment.js'
import { undeclaredString } from './read.js'
import type { Deployment, DeploymentStatus } from './types.js'

// Annotated explicitly: these three models reference each other, and without a type here
// TypeScript cannot infer through the cycle.
/**
 * Both halves of the dotted status carry meaning, so the whole thing is titled rather than just
 * the verb: `deployment.succeeded` reads "Deployment succeeded", which is what tells it apart from
 * `build.succeeded`.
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
    'failureReason',
    'branchName',
    'phpMajorVersion',
    'buildCommand',
    'nodeVersion',
    'usesOctane',
    'usesHibernation',
    'environment',
    'initiatorId',
    'initiator',
    'slug',
    'hibernationWakeUpInterval',
    'trigger',
    'triggerReference',
    'isRollbackTarget',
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

    // Only the flat `commit_*` attributes are in the spec. A nested `commit` object is preferred
    // where one arrives, which is why it is typed by hand rather than through the schema.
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
      initiator: (() => {
        const user = resolveIncluded(included, relationships?.initiator, 'users')

        return user
          ? {
              id: user.id,
              name: user.attributes?.name ?? '',
              email: user.attributes?.email ?? '',
              avatarUrl: user.attributes?.avatar_url ?? null,
              createdAt: user.attributes?.created_at ?? null,
            }
          : null
      })(),
      slug: attributes?.slug ?? null,
      hibernationWakeUpInterval: attributes?.hibernation_wake_up_interval ?? null,
      trigger: attributes?.trigger ?? null,
      triggerReference: attributes?.trigger_reference ?? null,
      isRollbackTarget: attributes?.is_rollback_target ?? false,
    }
  },
})

/** The label a monitor shows: the plain one, with a `!` once nothing more will happen. */
export const deploymentMonitorLabel = (status: DeploymentStatus): string =>
  `${deploymentStatusLabel(status)}${FINISHED.has(status) ? '!' : ''}`

/** Succeeded, failed or canceled. Nothing else is an ending. */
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
 * `build.succeeded` is **not** an ending, which is the non-obvious part: the build finishing is
 * only half of it, so the loop keeps polling. `deploymentMonitorLabel` gives it the exclamation
 * mark anyway, because a person watching wants to know the build landed — the punctuation and the
 * predicate are answering different questions.
 */
export const deploymentIsFinished = (deployment: Deployment): boolean =>
  deployment.status === 'deployment.succeeded' ||
  deploymentHasFailed(deployment) ||
  deployment.status === 'cancelled'

export const deploymentHasFailed = (deployment: Deployment): boolean =>
  FAILED.has(deployment.status)

/** `failed` is the API's own ending for a deployment that broke outside either step. */
const FAILED = new Set<DeploymentStatus>(['build.failed', 'deployment.failed', 'failed'])

/** Seconds from `startedAt` to `finishedAt`, or to now while it is still running. */
export const deploymentSeconds = (deployment: Deployment, now: Date = new Date()): number =>
  elapsedSeconds(deployment.startedAt, deployment.finishedAt, now)
