import {
  relationshipId,
  relationshipIds,
  resolveIncluded,
  resolveIncludedCollection,
} from '../api/jsonapi.js'
import type { Model } from './define-model.js'
import { defineModel } from './define-model.js'
import { DeploymentModel } from './deployment.js'
import { EnvironmentModel } from './environment.js'
import { OrganizationModel } from './organization.js'
import { baseUrl } from '../core/cloud.js'
import type { Application } from './types.js'

// Annotated explicitly: these three models reference each other, and without a type here
// TypeScript cannot infer through the cycle.
/**
 * Where the application lives in the dashboard: the organization and application slugs, then the
 * environment. There is no id-based route, so nothing here may be built from ids.
 */
export function applicationUrl(application: Application, environmentName?: string): string {
  const environment =
    environmentName ??
    application.environments.find((candidate) => candidate.id === application.defaultEnvironmentId)
      ?.name

  return [baseUrl(), application.organization?.slug, application.slug, environment]
    .filter((part) => part !== undefined && part !== null && part !== '')
    .join('/')
}

export const ApplicationModel: Model<Application, 'applications'> = defineModel<Application>()({
  resourceType: 'applications',
  fields: [
    'id',
    'name',
    'slug',
    'region',
    'environmentIds',
    'deploymentIds',
    'repositoryFullName',
    'repositoryBranch',
    'sourceControlProviderType',
    'slackChannel',
    'avatarUrl',
    'rootDirectory',
    'framework',
    'language',
    'notes',
    'createdAt',
    'repositoryId',
    'organizationId',
    'defaultEnvironmentId',
    'organization',
    'environments',
    'deployments',
  ],
  defaultIncludes: ['organization', 'environments', 'defaultEnvironment'],
  mask: (application, reveal) => ({
    ...application,
    environments: application.environments.map((environment) =>
      EnvironmentModel.mask(environment, reveal),
    ),
    deployments: application.deployments.map((deployment) =>
      DeploymentModel.mask(deployment, reveal),
    ),
  }),
  fromResource: (resource, included) => {
    const attributes = resource.attributes
    const relationships = resource.relationships

    const organization = resolveIncluded(included, relationships?.organization, 'organizations')

    return {
      id: resource.id,
      name: attributes?.name ?? '',
      slug: attributes?.slug ?? '',
      region: attributes?.region ?? '',
      environmentIds: relationshipIds(relationships?.environments),
      deploymentIds: relationshipIds(relationships?.deployments),
      repositoryFullName: attributes?.repository?.full_name ?? null,
      repositoryBranch: attributes?.repository?.default_branch ?? null,
      sourceControlProviderType: attributes?.source_control_provider_type ?? null,
      slackChannel: attributes?.slack_channel ?? null,
      avatarUrl: attributes?.avatar_url ?? null,
      rootDirectory: attributes?.root_directory ?? null,
      framework: attributes?.framework ?? null,
      language: attributes?.language ?? null,
      notes: attributes?.notes ?? null,
      createdAt: attributes?.created_at ?? null,
      repositoryId: relationshipId(relationships?.repository),
      organizationId: relationshipId(relationships?.organization),
      defaultEnvironmentId: relationshipId(relationships?.defaultEnvironment),
      organization: organization ? OrganizationModel.fromResource(organization, included) : null,
      environments: resolveIncludedCollection(
        included,
        relationships?.environments,
        'environments',
      ).map((environment) => EnvironmentModel.fromResource(environment, included)),
      deployments: resolveIncludedCollection(
        included,
        relationships?.deployments,
        'deployments',
      ).map((deployment) => DeploymentModel.fromResource(deployment, included)),
    }
  },
})
