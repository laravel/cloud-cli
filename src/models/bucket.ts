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

/** Where Cloud places a bucket's data. Only `automatic` goes with an `eu` or `us` jurisdiction. */
export const LOCATION_HINTS = [
  { value: 'automatic', label: 'Automatic' },
  { value: 'wnam', label: 'Western North America' },
  { value: 'enam', label: 'Eastern North America' },
  { value: 'weur', label: 'Western Europe' },
  { value: 'eeur', label: 'Eastern Europe' },
  { value: 'apac', label: 'Asia-Pacific' },
  { value: 'oc', label: 'Oceania' },
]

export const locationHintLabel = (value: string | null): string | null =>
  value === null ? null : (LOCATION_HINTS.find((hint) => hint.value === value)?.label ?? value)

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
    'locationHint',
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
    locationHint: resource.attributes?.location_hint ?? null,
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
