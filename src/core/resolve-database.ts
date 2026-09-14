import { DatabaseModel } from '../models/database.js'
import { DatabaseSnapshotModel } from '../models/database-snapshot.js'
import type { Database, DatabaseCluster, DatabaseSnapshot } from '../models/types.js'
import { ID_PREFIX, isDatabaseId } from './id-prefixes.js'
import { resolveDatabaseCluster } from './resolve-database-cluster.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

const clusterFor = (
  context: ResolverContext,
  cluster: DatabaseCluster | string | undefined,
): Promise<DatabaseCluster> =>
  typeof cluster === 'object' && cluster !== null
    ? Promise.resolve(cluster)
    : resolveDatabaseCluster(context, cluster)

export const fetchDatabases = async (
  context: ResolverContext,
  clusterId: string,
): Promise<Database[]> => {
  const { data } = await context.client.GET('/databases/clusters/{database}/databases', {
    params: { path: { database: clusterId } },
  })

  return (data?.data ?? []).map((resource) => DatabaseModel.fromResource(resource))
}

/** A schema is identified by a numeric id, so its resolver tests rather than prefixes. */
export function resolveDatabase(
  context: ResolverContext,
  identifier?: string,
  options: {
    cluster?: DatabaseCluster | string | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<Database> {
  return resolver<Database>({
    label: 'Database',
    listCommand: 'database:list',
    isId: isDatabaseId,
    id: (database) => database.id,
    name: (database) => database.name,
    fetchOne: async (inner, id) => {
      const cluster = await clusterFor(inner, options.cluster)

      return (await fetchDatabases(inner, cluster.id)).find((db) => db.id === id) ?? null
    },
    fetchAll: async (inner) => fetchDatabases(inner, (await clusterFor(inner, options.cluster)).id),
  })(context, identifier, { announce: options.announce })
}

export const fetchSnapshots = async (
  context: ResolverContext,
  clusterId: string,
): Promise<DatabaseSnapshot[]> => {
  const { data } = await context.client.GET('/databases/clusters/{database}/snapshots', {
    params: { path: { database: clusterId } },
  })

  return (data?.data ?? []).map((resource) => DatabaseSnapshotModel.fromResource(resource))
}

export function resolveDatabaseSnapshot(
  context: ResolverContext,
  identifier?: string,
  options: {
    cluster?: DatabaseCluster | string | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<DatabaseSnapshot> {
  return resolver<DatabaseSnapshot>({
    label: 'Snapshot',
    listCommand: 'database-snapshot:list',
    isId: (candidate) => candidate.startsWith(ID_PREFIX.databaseSnapshot),
    id: (snapshot) => snapshot.id,
    name: (snapshot) => snapshot.name,
    fetchOne: fetchSnapshot,
    fetchAll: async (inner) => fetchSnapshots(inner, (await clusterFor(inner, options.cluster)).id),
  })(context, identifier, { announce: options.announce })
}

/** A snapshot listed under its cluster has no status; the single-resource endpoint has. */
export async function fetchSnapshot(
  context: ResolverContext,
  id: string,
): Promise<DatabaseSnapshot | null> {
  const { CloudApiError } = await import('../api/errors.js')

  try {
    const { data } = await context.client.GET('/database-snapshots/{databaseSnapshot}', {
      params: { path: { databaseSnapshot: id } },
    })

    return data === undefined ? null : DatabaseSnapshotModel.fromResource(data.data)
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}
