import { maskConnection } from '../core/sensitive.js'
import { relationshipIds } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { undeclaredRecord } from './read.js'
import type { Cache } from './types.js'

export const CacheModel = defineModel<Cache>()({
  resourceType: 'caches',
  fields: [
    'id',
    'type',
    'name',
    'status',
    'region',
    'clusterId',
    'size',
    'autoUpgradeEnabled',
    'isPublic',
    'publicAccessStatus',
    'evictionPolicy',
    'usesHibernation',
    'hibernationTimeout',
    'createdAt',
    'connection',
    'environmentIds',
  ],
  mask: (cache, reveal) => ({
    ...cache,
    connection: maskConnection(cache.connection, reveal),
  }),
  fromResource: (resource) => ({
    id: resource.id,
    type: resource.attributes?.type ?? '',
    name: resource.attributes?.name ?? '',
    status: resource.attributes?.status ?? 'unknown',
    region: resource.attributes?.region ?? '',
    clusterId: resource.attributes?.cluster_id ?? null,
    size: resource.attributes?.size ?? '',
    autoUpgradeEnabled: resource.attributes?.auto_upgrade_enabled ?? false,
    isPublic: resource.attributes?.is_public ?? false,
    publicAccessStatus: resource.attributes?.public_access_status ?? null,
    evictionPolicy: resource.attributes?.eviction_policy ?? null,
    usesHibernation: resource.attributes?.uses_hibernation ?? false,
    hibernationTimeout: resource.attributes?.hibernation_timeout ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    connection: undeclaredRecord(resource.attributes, 'connection'),
    environmentIds: relationshipIds(resource.relationships?.environments),
  }),
})
