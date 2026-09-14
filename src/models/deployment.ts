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
