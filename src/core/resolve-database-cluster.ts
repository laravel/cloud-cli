import { DatabaseClusterModel } from '../models/database-cluster.js'
import type { DatabaseCluster } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export const fetchDatabaseClusters = async (
  context: ResolverContext,
): Promise<DatabaseCluster[]> => {
  const { data } = await context.client.GET('/databases/clusters', {
    params: { query: { include: ['databases'] } },
  })

  return (data?.data ?? []).map((resource) =>
    DatabaseClusterModel.fromResource(resource, data?.included),
  )
}

const fetchOne = async (context: ResolverContext, id: string): Promise<DatabaseCluster | null> => {
  const { CloudApiError } = await import('../api/errors.js')

  try {
    const { data } = await context.client.GET('/databases/clusters/{database}', {
      params: { path: { database: id }, query: { include: ['databases'] } },
    })

    return data === undefined ? null : DatabaseClusterModel.fromResource(data.data, data.included)
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}

/** How a databasecluster reads in a table — the list command and the picker share it. */
export const DATABASE_CLUSTER_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Status', 'Region', 'Schemas'],
  row: (cluster: DatabaseCluster) => [
    cluster.name,
    cluster.type,
    cluster.status,
    cluster.region,
    cluster.schemas.map((schema) => schema.name).join('\n'),
  ],
}

export const resolveDatabaseCluster = resolver<DatabaseCluster>({
  label: 'Database',
  listCommand: 'database-cluster:list',
  words: {
    subject: 'database cluster',
    identifier: 'database cluster ID or name',
    available: 'clusters',
  },
  isId: (identifier) => identifier.startsWith(ID_PREFIX.databaseCluster),
  id: (cluster) => cluster.id,
  name: (cluster) => cluster.name,
  fetchOne,
  fetchAll: fetchDatabaseClusters,
  columns: DATABASE_CLUSTER_COLUMNS,
})
