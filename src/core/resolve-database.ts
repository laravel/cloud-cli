import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/nib/contract'
import { pageQuery, toPage } from '../api/pages.js'
import { DatabaseModel } from '../models/database.js'
import { DatabaseSnapshotModel } from '../models/database-snapshot.js'
import type { Database, DatabaseCluster, DatabaseSnapshot } from '../models/types.js'
import { ID_PREFIX, isDatabaseId } from './id-prefixes.js'
import { resolveDatabaseCluster } from './resolve-database-cluster.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'
import { memoize } from './memoize.js'

const clusterFor = (
  context: ResolverContext,
  cluster: DatabaseCluster | string | undefined,
): Promise<DatabaseCluster> =>
  typeof cluster === 'object' && cluster !== null
    ? Promise.resolve(cluster)
    : resolveDatabaseCluster(context, cluster)

/** A schema is only addressable under its cluster, so the id alone will not fetch it. */
const fetchDatabase = (
  context: ResolverContext,
  clusterId: string,
  id: string,
): Promise<Database | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/databases/clusters/{database}/databases/{schema}', {
      params: { path: { database: clusterId, schema: id } },
    })

    return data === undefined ? null : DatabaseModel.fromResource(data.data)
  })

export const fetchDatabases = async (
  context: ResolverContext,
  clusterId: string,
  page = 1,
): Promise<Page<Database>> => {
  const { data } = await context.client.GET('/databases/clusters/{database}/databases', {
    params: { path: { database: clusterId }, query: pageQuery(page) },
  })

  return toPage(data, (resource) => DatabaseModel.fromResource(resource))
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
  const scope = memoize(() => clusterFor(context, options.cluster))

  return resolver<Database>({
    label: 'Database',
    scope,
    // The single-schema GET is scoped to the cluster, so an id still needs one resolved first.
    idNeedsScope: true,
    listCommand: 'database:list',
    isId: isDatabaseId,
    id: (database) => database.id,
    name: (database) => database.name,
    fetchOne: async (inner, id) => fetchDatabase(inner, (await scope()).id, id),
    fetchPage: async (inner, page) => fetchDatabases(inner, (await scope()).id, page),
  })(context, identifier, { announce: options.announce })
}

export const fetchSnapshots = async (
  context: ResolverContext,
  clusterId: string,
  page = 1,
): Promise<Page<DatabaseSnapshot>> => {
  const { data } = await context.client.GET('/databases/clusters/{database}/snapshots', {
    params: { path: { database: clusterId }, query: pageQuery(page) },
  })

  return toPage(data, (resource) => DatabaseSnapshotModel.fromResource(resource))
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
  const snapshotScope = memoize(() => clusterFor(context, options.cluster))

  return resolver<DatabaseSnapshot>({
    label: 'Database snapshot',
    listCommand: 'database-snapshot:list',
    isId: (candidate) => candidate.startsWith(ID_PREFIX.databaseSnapshot),
    id: (snapshot) => snapshot.id,
    name: (snapshot) => snapshot.name,
    scope: snapshotScope,
    fetchOne: fetchSnapshot,
    fetchPage: async (inner, page) => fetchSnapshots(inner, (await snapshotScope()).id, page),
  })(context, identifier, { announce: options.announce })
}

/** A snapshot listed under its cluster has no status; the single-resource endpoint has. */
export async function fetchSnapshot(
  context: ResolverContext,
  id: string,
): Promise<DatabaseSnapshot | null> {
  return nullIfNotFound(async () => {
    const { data } = await context.client.GET('/database-snapshots/{databaseSnapshot}', {
      params: { path: { databaseSnapshot: id } },
    })

    return data === undefined ? null : DatabaseSnapshotModel.fromResource(data.data)
  })
}
