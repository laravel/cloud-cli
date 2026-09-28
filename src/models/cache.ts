import { maskSensitiveKeys } from '@laravel/nib/contract'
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
    'size',
    'autoUpgradeEnabled',
    'isPublic',
    'usesHibernation',
    'hibernationTimeout',
    'createdAt',
    'connection',
    'environmentIds',
  ],
  mask: (cache, reveal) => ({
    ...cache,
    connection: maskSensitiveKeys(cache.connection, reveal),
  }),
  fromResource: (resource) => ({
    id: resource.id,
    type: resource.attributes?.type ?? '',
    name: resource.attributes?.name ?? '',
    status: resource.attributes?.status ?? 'unknown',
    region: resource.attributes?.region ?? '',
    size: resource.attributes?.size ?? '',
    autoUpgradeEnabled: resource.attributes?.auto_upgrade_enabled ?? false,
    isPublic: resource.attributes?.is_public ?? false,
    usesHibernation: resource.attributes?.uses_hibernation ?? false,
    hibernationTimeout: resource.attributes?.hibernation_timeout ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    connection: undeclaredRecord(resource.attributes, 'connection'),
    environmentIds: relationshipIds(resource.relationships?.environments),
  }),
})
