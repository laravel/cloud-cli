import { mask } from '@laravel/baton/core'
import { resolveIncludedCollection } from '../api/jsonapi.js'
import { DatabaseModel } from './database.js'
import { defineModel } from './define-model.js'
import type { DatabaseUser } from './types.js'

/**
 * A list response shares one `included` array across every user, so the relationship is the only
 * thing tying a database to its own user. Without `include=databases` there is no relationship at
 * all, and every user would read as reaching nothing.
 */
export const DatabaseUserModel = defineModel<DatabaseUser>()({
  resourceType: 'databaseUsers',
  fields: ['id', 'username', 'type', 'status', 'createdAt', 'password', 'databases'],
  defaultIncludes: ['databases'],
  mask: (user, reveal) => ({ ...user, password: mask(user.password, reveal) }),
  fromResource: (resource, included) => ({
    id: resource.id,
    username: resource.attributes?.username ?? '',
    type: resource.attributes?.type ?? '',
    status: resource.attributes?.status ?? '',
    createdAt: resource.attributes?.created_at ?? null,
    password: resource.attributes?.password ?? null,
    databases: resolveIncludedCollection(
      included,
      resource.relationships?.databases,
      'databaseSchemas',
    ).map((database) => DatabaseModel.fromResource(database)),
  }),
})

const TYPE_LABELS: Record<string, string> = {
  superuser: 'Superuser',
  read_write: 'Read and write',
  read_only: 'Read only',
}

export const databaseUserTypeLabel = (type: string): string => TYPE_LABELS[type] ?? type

export const isSuperuser = (user: DatabaseUser): boolean => user.type === 'superuser'

/** The databases a user reaches, as a table cell or a detail row reads them. */
export const databaseNames = (databases: readonly { name: string }[]): string =>
  databases.map((database) => database.name).join(', ')
