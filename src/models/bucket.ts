import { relationshipIds } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { undeclaredArray } from './read.js'
import type { Bucket } from './types.js'

/** The PHP calls this `ObjectStorageBucket`; the API calls the resource `filesystems`. */
export const BucketModel = defineModel<Bucket>()({
  resourceType: 'filesystems',
  fields: [
    'id',
    'name',
    'type',
    'status',
    'visibility',
    'jurisdiction',
    'endpoint',
    'url',
    'allowedOrigins',
    'createdAt',
    'keyIds',
  ],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    type: resource.attributes?.type ?? '',
    status: resource.attributes?.status ?? '',
    visibility: resource.attributes?.visibility ?? '',
    jurisdiction: resource.attributes?.jurisdiction ?? '',
    endpoint: resource.attributes?.endpoint ?? null,
    url: resource.attributes?.url ?? null,
    allowedOrigins: undeclaredArray(resource.attributes, 'allowed_origins'),
    createdAt: resource.attributes?.created_at ?? null,
    keyIds: relationshipIds(resource.relationships?.keys),
  }),
})
