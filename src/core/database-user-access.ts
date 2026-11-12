import { oneOf } from '../api/requests.js'
import { storeDatabaseUserRequestTypeValues } from '../api/schema.js'
import { databaseUserTypeLabel } from '../models/database-user.js'
import type { Database, DatabaseCluster } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { CloudError } from './errors.js'

/** What a user can be given. Cloud creates the superuser itself, so it is not one of them. */
export type AssignableType = (typeof storeDatabaseUserRequestTypeValues)[number]

export const TYPE_OPTIONS = storeDatabaseUserRequestTypeValues.map((value) => ({
  value,
  label: databaseUserTypeLabel(value),
}))

export function assignableType(type: string): AssignableType {
  const chosen = oneOf(storeDatabaseUserRequestTypeValues, type)

  if (chosen === undefined) {
    throw new CloudError(
      `Unknown permission [${type}]. Use one of: ${storeDatabaseUserRequestTypeValues.join(', ')}.`,
      { code: 'invalid_usage' },
    )
  }

  return chosen
}

export const askType = (ui: Ui, current: string | undefined): Promise<string> =>
  ui.select({ label: 'Permission', options: TYPE_OPTIONS, defaultValue: current ?? 'read_write' })

/**
 * Databases are named by id or by name. A name the cluster does not have is refused here, since
 * an id the API does not recognize is otherwise its only answer.
 */
export function databasesNamed(
  cluster: DatabaseCluster,
  identifiers: readonly string[],
): Database[] {
  const found = identifiers.map((identifier) => {
    const database = cluster.schemas.find(
      (schema) => schema.id === identifier || schema.name === identifier,
    )

    if (database === undefined) {
      throw new CloudError(
        cluster.schemas.length === 0
          ? `Unknown database [${identifier}]: \`${cluster.name}\` has no databases.`
          : `Unknown database [${identifier}]. Use one of: ${cluster.schemas.map((schema) => schema.name).join(', ')}.`,
        { code: 'invalid_usage' },
      )
    }

    return database
  })

  return found.filter((database, index) => found.indexOf(database) === index)
}

/** A cluster with no databases has nothing to choose, so nobody is asked. */
export async function askDatabases(
  ui: Ui,
  cluster: DatabaseCluster,
  chosen: readonly string[],
): Promise<string[]> {
  if (cluster.schemas.length === 0) {
    return []
  }

  return [
    ...(await ui.multiselect({
      label: 'Databases',
      options: cluster.schemas.map((schema) => ({ value: schema.id, label: schema.name })),
      defaultValues: databasesNamed(cluster, chosen).map((database) => database.id),
      hint: 'The user can reach only the databases you pick.',
    })),
  ]
}
