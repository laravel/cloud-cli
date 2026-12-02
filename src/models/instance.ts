import { relationshipId, relationshipIds, resolveIncluded } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { EnvironmentModel } from './environment.js'
import type { Instance } from './types.js'

export const InstanceModel = defineModel<Instance>()({
  resourceType: 'instances',
  fields: [
    'id',
    'name',
    'type',
    'size',
    'scalingType',
    'minReplicas',
    'maxReplicas',
    'usesScheduler',
    'sleepWithApp',
    'scalingCpuThresholdPercentage',
    'scalingMemoryThresholdPercentage',
    'queueStatus',
    'queueType',
    'paused',
    'isDefault',
    'visibilityTimeout',
    'shutdownTimeout',
    'pollingInterval',
    'hibernationTimeout',
    'usesOctane',
    'usesInertiaSsr',
    'probes',
    'retireAt',
    'retiredAt',
    'createdAt',
    'environmentId',
    'backgroundProcessIds',
    'environment',
  ],
  mask: (instance, reveal) => ({
    ...instance,
    environment: instance.environment ? EnvironmentModel.mask(instance.environment, reveal) : null,
  }),
  fromResource: (resource, included) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    type: resource.attributes?.type ?? '',
    size: resource.attributes?.size ?? '',
    scalingType: resource.attributes?.scaling_type ?? '',
    minReplicas: resource.attributes?.min_replicas ?? 0,
    maxReplicas: resource.attributes?.max_replicas ?? 0,
    usesScheduler: resource.attributes?.uses_scheduler ?? false,
    sleepWithApp: resource.attributes?.sleep_with_app ?? false,
    scalingCpuThresholdPercentage: resource.attributes?.scaling_cpu_threshold_percentage ?? null,
    scalingMemoryThresholdPercentage:
      resource.attributes?.scaling_memory_threshold_percentage ?? null,
    queueStatus: resource.attributes?.queue_status ?? null,
    queueType: resource.attributes?.queue_type ?? null,
    paused: resource.attributes?.paused ?? null,
    isDefault: resource.attributes?.is_default ?? null,
    visibilityTimeout: resource.attributes?.visibility_timeout ?? null,
    shutdownTimeout: resource.attributes?.shutdown_timeout ?? null,
    pollingInterval: resource.attributes?.polling_interval ?? null,
    hibernationTimeout: resource.attributes?.hibernation_timeout ?? null,
    usesOctane: resource.attributes?.uses_octane ?? null,
    usesInertiaSsr: resource.attributes?.uses_inertia_ssr ?? null,
    probes: resource.attributes?.probes ?? null,
    retireAt: resource.attributes?.retire_at ?? null,
    retiredAt: resource.attributes?.retired_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    environmentId: relationshipId(resource.relationships?.environment),
    backgroundProcessIds: relationshipIds(resource.relationships?.backgroundProcesses),
    environment: environmentFrom(included, resource.relationships?.environment),
  }),
})

/** Present only when `environment` was side-loaded, which is how `instance:update` reads it. */
function environmentFrom(
  included: Parameters<typeof resolveIncluded>[0],
  relationship: Parameters<typeof resolveIncluded>[1],
): Instance['environment'] {
  const resource = resolveIncluded(included, relationship, 'environments')

  return resource === null ? null : EnvironmentModel.fromResource(resource, included)
}

/** `2` when they match, `2-5` when they do not — as both the table and the detail view show it. */
export const replicaRange = (instance: Instance): string =>
  instance.minReplicas === instance.maxReplicas
    ? String(instance.minReplicas)
    : `${instance.minReplicas}-${instance.maxReplicas}`
