import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { DatabaseClusterModel } from '../models/database-cluster.js'
import type { DatabaseCluster } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export type DatabaseClusterFilters = {
  name?: string | undefined
  type?: string | undefined
  region?: string | undefined
  status?: string | undefined
}

export const fetchDatabaseClusters = async (
  context: ResolverContext,
  page = 1,
  filters: DatabaseClusterFilters = {},
): Promise<Page<DatabaseCluster>> => {
  const { data } = await context.client.GET('/databases/clusters', {
    params: {
      query: {
        include: ['databases'],
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.type === undefined ? {} : { 'filter[type]': filters.type }),
        ...(filters.region === undefined ? {} : { 'filter[region]': filters.region }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
        ...pageQuery(page),
      },
    },
  })

  return toPage(data, (resource) => DatabaseClusterModel.fromResource(resource, data?.included))
}

const fetchOne = (context: ResolverContext, id: string): Promise<DatabaseCluster | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/databases/clusters/{database}', {
      params: { path: { database: id }, query: { include: ['databases'] } },
    })

    return data === undefined ? null : DatabaseClusterModel.fromResource(data.data, data.included)
  })

/** How a databasecluster reads in a table — the list command and the picker share it. */
export const DATABASE_CLUSTER_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Status', 'Region', 'Schemas'],
  row: (cluster: DatabaseCluster) => [
    cluster.id,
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
  fetchPage: (context, page, name) => fetchDatabaseClusters(context, page, { name }),
  filtersByName: true,
  columns: DATABASE_CLUSTER_COLUMNS,
})
