import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import {
  databaseNames,
  databaseUserTypeLabel,
  DatabaseUserModel,
  isSuperuser,
} from '../models/database-user.js'
import type { DatabaseCluster, DatabaseUser } from '../models/types.js'
import { CloudError } from './errors.js'
import { ID_PREFIX } from './id-prefixes.js'
import { memoize } from './memoize.js'
import { resolveDatabaseCluster } from './resolve-database-cluster.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export const fetchDatabaseUsers = async (
  context: ResolverContext,
  clusterId: string,
  page = 1,
): Promise<Page<DatabaseUser>> => {
  const { data } = await context.client.GET('/databases/clusters/{database}/users', {
    params: {
      path: { database: clusterId },
      query: { include: ['databases'], ...pageQuery(page) },
    },
  })

  return toPage(data, (resource) => DatabaseUserModel.fromResource(resource, data?.included))
}

export const fetchDatabaseUser = (
  context: ResolverContext,
  clusterId: string,
  id: string,
): Promise<DatabaseUser | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET(
      '/databases/clusters/{database}/users/{databaseUser}',
      {
        params: {
          path: { database: clusterId, databaseUser: id },
          query: { include: ['databases'] },
        },
      },
    )

    return data === undefined ? null : DatabaseUserModel.fromResource(data.data, data.included)
  })

/** How a database user reads in a table — the list command and the picker share it. */
export const DATABASE_USER_COLUMNS = {
  headers: ['ID', 'Username', 'Permission', 'Status', 'Databases'],
  row: (user: DatabaseUser) => [
    user.id,
    user.username,
    databaseUserTypeLabel(user.type),
    user.status,
    databaseNames(user.databases) || '—',
  ],
}

/**
 * A user is only addressable under its cluster. With `editable`, the superuser is left out of the
 * picker and refused when named: Cloud manages it, and will not update or delete it.
 */
export async function resolveDatabaseUser(
  context: ResolverContext,
  identifier?: string,
  options: {
    cluster?: DatabaseCluster | string | undefined
    editable?: boolean
    announce?: boolean | undefined
  } = {},
): Promise<DatabaseUser> {
  const scope = memoize((): Promise<DatabaseCluster> =>
    typeof options.cluster === 'object'
      ? Promise.resolve(options.cluster)
      : resolveDatabaseCluster(context, options.cluster),
  )
  // Only the picker is filtered. A superuser named outright is found, then refused by name, which
  // says more than "not found" would.
  const hideSuperuser = options.editable === true && identifier === undefined

  const user = await resolver<DatabaseUser>({
    label: 'Database user',
    listCommand: 'database-user:list',
    words: { identifier: 'database user ID or username' },
    isId: (candidate) => candidate.startsWith(ID_PREFIX.databaseUser),
    id: (found) => found.id,
    name: (found) => found.username,
    scope,
    idNeedsScope: true,
    fetchOne: async (inner, id) => fetchDatabaseUser(inner, (await scope()).id, id),
    fetchPage: async (inner, page) => {
      const fetched = await fetchDatabaseUsers(inner, (await scope()).id, page)

      if (!hideSuperuser) {
        return fetched
      }

      const items = fetched.items.filter((found) => !isSuperuser(found))
      const hidden = fetched.items.length - items.length

      return { ...fetched, items, total: fetched.total === null ? null : fetched.total - hidden }
    },
    columns: DATABASE_USER_COLUMNS,
  })(context, identifier, { announce: options.announce })

  if (options.editable === true && isSuperuser(user)) {
    throw new CloudError(
      `\`${user.username}\` is the cluster's superuser, which Laravel Cloud manages. It cannot be changed or deleted.`,
    )
  }

  return user
}
