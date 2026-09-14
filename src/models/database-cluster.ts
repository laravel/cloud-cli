import { maskSensitiveKeys } from '../core/sensitive.js'
import { resolveIncludedCollection } from '../api/jsonapi.js'
import { DatabaseModel } from './database.js'
import { defineModel } from './define-model.js'
import { undeclaredRecord, undeclaredString } from './read.js'
import type { DatabaseCluster } from './types.js'

/**
 * The PHP calls this `DatabaseCluster`; the API calls the resource `databases`, and the schemas
 * inside it `databaseSchemas`. A list response shares one `included` array across every cluster,
 * so the relationship is the only thing tying a schema to its own cluster.
 */
export const DatabaseClusterModel = defineModel<DatabaseCluster>()({
  resourceType: 'databases',
  fields: [
    'id',
    'name',
    'type',
    'status',
    'region',
    'config',
    'connection',
    'createdAt',
    'updatedAt',
    'schemas',
  ],
  defaultIncludes: ['databases'],
  mask: (cluster, reveal) => ({
    ...cluster,
    connection: maskSensitiveKeys(cluster.connection, reveal),
  }),
  fromResource: (resource, included) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    type: resource.attributes?.type ?? '',
    status: resource.attributes?.status ?? '',
    region: resource.attributes?.region ?? '',
    config: undeclaredRecord(resource.attributes, 'config'),
    connection: undeclaredRecord(resource.attributes, 'connection'),
    createdAt: resource.attributes?.created_at ?? null,
    updatedAt: undeclaredString(resource.attributes, 'updated_at'),
    schemas: resolveIncludedCollection(
      included,
      resource.relationships?.databases,
      'databaseSchemas',
    ).map((schema) => DatabaseModel.fromResource(schema)),
  }),
})
