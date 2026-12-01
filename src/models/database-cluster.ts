import { booleanWord } from '@laravel/baton/oclif'
import { maskConnection } from '../core/sensitive.js'
import { resolveIncludedCollection } from '../api/jsonapi.js'
import { DatabaseModel } from './database.js'
import { defineModel } from './define-model.js'
import { undeclaredRecord } from './read.js'
import type { DatabaseCluster } from './types.js'

/**
 * The API calls this resource `databases`, and the schemas inside it `databaseSchemas`. A list
 * response shares one `included` array across every cluster, so the relationship is the only thing
 * tying a schema to its own cluster.
 */
export const DatabaseClusterModel = defineModel<DatabaseCluster>()({
  resourceType: 'databases',
  fields: [
    'id',
    'name',
    'type',
    'version',
    'status',
    'region',
    'clusterId',
    'config',
    'connection',
    'createdAt',
    'supportsPitr',
    'earliestRestoreTime',
    'schemas',
  ],
  defaultIncludes: ['databases'],
  mask: (cluster, reveal) => ({
    ...cluster,
    connection: maskConnection(cluster.connection, reveal),
  }),
  fromResource: (resource, included) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    type: resource.attributes?.type ?? '',
    version: resource.attributes?.version ?? null,
    status: resource.attributes?.status ?? '',
    region: resource.attributes?.region ?? '',
    clusterId: resource.attributes?.cluster_id ?? null,
    config: undeclaredRecord(resource.attributes, 'config'),
    connection: undeclaredRecord(resource.attributes, 'connection'),
    createdAt: resource.attributes?.created_at ?? null,
    supportsPitr: readSupportsPitr(resource.attributes?.supports_pitr),
    earliestRestoreTime: resource.attributes?.earliest_restore_time ?? null,
    schemas: resolveIncludedCollection(
      included,
      resource.relationships?.databases,
      'databaseSchemas',
    ).map((schema) => DatabaseModel.fromResource(schema)),
  }),
})

/** The spec types it a boolean, but the API has sent `"true"` and `"1"` as well; read all three. */
function readSupportsPitr(value: unknown): boolean | null {
  if (typeof value === 'boolean') {
    return value
  }

  if (typeof value === 'number') {
    return value === 1
  }

  return typeof value === 'string' ? (booleanWord(value) ?? false) : null
}
