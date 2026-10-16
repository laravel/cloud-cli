import { relationshipIds } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { undeclaredArray, undeclaredRecord } from './read.js'
import type { Bucket } from './types.js'

/** The labels the dashboard gives them; `default` lets Cloud place the bucket. */
export const JURISDICTIONS = [
  { value: 'default', label: 'Automatic' },
  { value: 'eu', label: 'European Union' },
  { value: 'us', label: 'United States' },
]

/** One Cloud added after this release reads as itself rather than blank. */
export const jurisdictionLabel = (value: string): string =>
  JURISDICTIONS.find((jurisdiction) => jurisdiction.value === value)?.label ?? value

/** The API calls this resource `filesystems`. */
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
    'corsSettings',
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
    // The whole CORS rule the flat `allowed_origins` above is one field of; the spec types both
    // `null`, so neither can be read off the generated attributes.
    corsSettings: undeclaredRecord(resource.attributes, 'cors_settings'),
    createdAt: resource.attributes?.created_at ?? null,
    keyIds: relationshipIds(resource.relationships?.keys),
  }),
})
