import { setTimeout as sleep } from 'node:timers/promises'
import type { CloudClient } from '../api/client.js'
import type { RequestBody } from '../api/requests.js'
import { asClusterConfig } from '../api/requests.js'
import { byVersion, fetchDatabaseTypes, type DatabaseType } from './database-types.js'
import { fetchPresets, pickPreset } from './database-presets.js'
import { CloudError } from './errors.js'
import { creatableType, fetchWebsocketClusterTypes, smallestTier } from './websocket.js'
import { DatabaseClusterModel } from '../models/database-cluster.js'
import { DatabaseModel } from '../models/database.js'
import { WebsocketApplicationModel } from '../models/websocket-application.js'
import { WebsocketClusterModel } from '../models/websocket-cluster.js'
import type {
  DatabaseCluster,
  Database,
  WebsocketApplication,
  WebsocketCluster,
} from '../models/types.js'
import type { ResolverContext } from './resolvers.js'
import type { Ui } from '../ui/headless.js'
import { cloud } from './laravel-cli.js'

/**
 * Creating the things `ship` creates, without asking about them.
 *
 * These are the bodies the create commands assemble from prompts, with the answers already
 * decided. They live here rather than in the commands because a command is a conversation and
 * `ship`'s opinionated path is not having one — and because `ship` needs to create a cluster and
 * then a schema inside it, which no single command does.
 */

/**
 * `--database` takes a word, not a type name.
 *
 * A word maps to a type and, optionally, a major version, because that is how people name a
 * database and not how the API models one. The major is matched by prefix: `/databases/types`
 * sends `17`/`18` for Neon and `8.0`/`8.4` for MySQL, and only the first field is what anyone says
 * out loud. A word without one takes the newest version offered, so `postgres` follows Neon from
 * 18 to 19 on its own.
 */
const ALIASES: Record<string, string> = {
  postgres: 'neon_serverless_postgres',
  mysql: 'laravel_mysql',
}

/** Types with presets, by their own name; `neon_serverless_postgres_17` is the type plus a major. */
const TYPES = ['neon_serverless_postgres', 'laravel_mysql']

export const DATABASE_WORDS = ['postgres', 'postgres<version>', 'mysql', ...TYPES]

/**
 * A type and optional major. `fallback` is the type to use where `type` isn't offered in the
 * region; only the default carries one, since a type someone named is never swapped for another.
 */
export type DatabaseWord = {
  type: string
  major?: string | undefined
  fallback?: string | undefined
}

/** MySQL, or Postgres where MySQL isn't offered, which is what the dashboard defaults to. */
export const DEFAULT_WORD: DatabaseWord = {
  type: 'laravel_mysql',
  fallback: 'neon_serverless_postgres',
}

export type DatabaseChoice = 'none' | DatabaseWord | undefined

/** `none`, a database word, or nothing said; refused by name when it is none of them. */
export function databaseFrom(flag: string | undefined): DatabaseChoice {
  if (flag === undefined || flag === '') {
    return undefined
  }

  if (flag.toLowerCase() === 'none') {
    return 'none'
  }

  const word = databaseWordFrom(flag)

  if (word === null) {
    throw new CloudError(
      `Unknown --database value "${flag}". Use one of: none, ${DATABASE_WORDS.join(', ')}.`,
      { code: 'invalid_usage' },
    )
  }

  return word
}

export function databaseWordFrom(value: string | undefined): DatabaseWord | null {
  if (value === undefined) {
    return { ...DEFAULT_WORD }
  }

  const word = value.toLowerCase()
  const versioned = /^(?<base>[a-z_]+?)_?(?<major>\d+)$/.exec(word)?.groups
  const base = versioned?.base ?? word
  const type = ALIASES[base] ?? (TYPES.includes(base) ? base : undefined)

  if (type === undefined) {
    return null
  }

  if (versioned?.major === undefined) {
    return { type }
  }

  // The retired MySQL type names squashed the version into the identifier: `laravel_mysql_84`.
  const major = type === 'laravel_mysql' && versioned.major === '84' ? '8.4' : versioned.major

  return { type, major }
}

type ClusterBody = RequestBody<'/databases/clusters', 'post'>

/** The word with its fallback applied, by what `/databases/types` lists for the region. */
export function inRegion(
  types: readonly DatabaseType[],
  word: DatabaseWord,
  region: string,
): DatabaseWord {
  if (word.fallback === undefined) {
    return word
  }

  const offered = types.find((type) => type.type === word.type)?.regions.includes(region) ?? false

  return offered ? word : { type: word.fallback }
}

/**
 * A cluster of the named type at the named preset.
 *
 * The version is chosen rather than named: `byVersion` sorts the dotted numbers so "newest" is
 * true by construction, and the requested major is a filter on top. A major the API no longer
 * offers falls back to the newest it does, which is what keeps `--database=postgres18` working
 * the day 19 replaces it.
 */
export async function createDatabaseCluster(
  context: ResolverContext,
  input: {
    type: string
    major?: string | undefined
    fallback?: string | undefined
    /** A key from `/databases/presets`, any case. Left out, it is `dev` or the first offered. */
    preset?: string | undefined
    name: string
    region: string
  },
): Promise<DatabaseCluster> {
  const types = await fetchDatabaseTypes(context)
  const { type, version } = offeredVersion(types, inRegion(types, input, input.region))

  const clusterType = type.type as ClusterBody['type']
  const region = input.region as ClusterBody['region']
  const preset = pickPreset(await fetchPresets(context, clusterType, region), input.preset, {
    type: type.type,
    region,
  })

  return createCluster(context.client, {
    name: input.name,
    type: clusterType,
    version,
    region,
    config: asClusterConfig(preset.config),
  })
}

/**
 * The type `/databases/types` offers by that name and the version to create, or a refusal by name.
 * Apart from `createDatabaseCluster` so a command can refuse before creating anything else.
 */
export function offeredVersion(
  types: readonly DatabaseType[],
  input: { type: string; major?: string | undefined },
): { type: DatabaseType; version: string } {
  const type = types.find((candidate) => candidate.type === input.type)

  if (type === undefined) {
    throw new CloudError(
      `Laravel Cloud does not offer the database type "${input.type}" for this organization.`,
      { code: 'resource_not_found' },
    )
  }

  const offered = [...type.versions].sort(byVersion)
  const wanted =
    input.major === undefined
      ? []
      : offered.filter(
          (version) => version === input.major || version.startsWith(`${input.major}.`),
        )

  const version = wanted.at(-1) ?? offered.at(-1) ?? ''

  if (version === '') {
    throw new CloudError(`Laravel Cloud offers no creatable version of "${input.type}".`, {
      code: 'resource_not_found',
    })
  }

  return { type, version }
}

async function createCluster(client: CloudClient, body: ClusterBody): Promise<DatabaseCluster> {
  const { data } = await client.POST('/databases/clusters', { body })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created database cluster.')
  }

  return DatabaseClusterModel.fromResource(data.data, data.included)
}

export async function createSchema(
  client: CloudClient,
  clusterId: string,
  name: string,
): Promise<Database> {
  const { data } = await client.POST('/databases/clusters/{database}/databases', {
    params: { path: { database: clusterId } },
    body: { name },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created database.')
  }

  return DatabaseModel.fromResource(data.data)
}

/**
 * The database to attach on a cluster someone picked: the name `ship` derives, unless the cluster
 * already holds a database by that name. Then it is that database, or a new one under a name they
 * type, since Cloud refuses a second database with the same name on one cluster.
 */
export async function pickSchema(
  ui: Pick<Ui, 'select' | 'text'>,
  cluster: DatabaseCluster,
  name: string,
): Promise<Database | string> {
  const existing = cluster.schemas.find((schema) => schema.name === name)

  if (existing === undefined) {
    return name
  }

  const choice = await ui.select({
    label: 'Database',
    options: [
      { value: 'new', label: 'Create a new database' },
      { value: 'existing', label: `Use ${name}` },
    ],
  })

  if (choice === 'existing') {
    return existing
  }

  const taken = cluster.schemas.map((schema) => schema.name)

  return ui.text({
    label: 'Database name',
    defaultValue: freeName(name, taken),
    required: true,
    validate: (value) => schemaNameProblem(value, taken),
  })
}

function freeName(name: string, taken: readonly string[]): string {
  let suffix = 2

  while (taken.includes(`${name}_${suffix}`)) {
    suffix += 1
  }

  return `${name}_${suffix}`
}

/** The rules `StoreDatabaseSchemaRequest` applies to a name, with the cluster's own names as taken. */
export function schemaNameProblem(name: string, taken: readonly string[]): string | undefined {
  if (!/^[a-z0-9_-]+$/.test(name)) {
    return 'Must contain only lowercase letters, numbers, hyphens and underscores'
  }

  if (name.length < 2 || name.length > 40) {
    return 'Must be between 2 and 40 characters'
  }

  return taken.includes(name)
    ? `A database named ${name} already exists on this cluster`
    : undefined
}

/** At the smallest tier the plan offers: nothing has said it needs more. */
export async function createWebsocketCluster(
  context: ResolverContext,
  input: { name: string; region: string },
): Promise<WebsocketCluster> {
  const type = creatableType(await fetchWebsocketClusterTypes(context))

  const { data } = await context.client.POST('/websocket-servers', {
    // `type` is required and the API takes exactly one value.
    body: {
      name: input.name,
      type: 'reverb',
      region: input.region as RequestBody<'/websocket-servers', 'post'>['region'],
      max_connections: smallestTier(type),
    },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created WebSocket cluster.')
  }

  return WebsocketClusterModel.fromResource(data.data)
}

export async function createWebsocketApplication(
  client: CloudClient,
  clusterId: string,
  name: string,
): Promise<WebsocketApplication> {
  const { data } = await client.POST('/websocket-servers/{websocketServer}/applications', {
    params: { path: { websocketServer: clusterId } },
    body: { name },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created WebSocket application.')
  }

  return WebsocketApplicationModel.fromResource(data.data)
}

/**
 * A name Cloud will take for a resource, derived from the application's.
 *
 * Snake case with dashes folded in. An application called `My Store` gives `my_store`, and a
 * repository-derived `my-store` gives the same, so the database beside an application is
 * recognizably its.
 */
export const derivedName = (from: string | null, fallback: string): string => {
  const snake = (from ?? '')
    .replaceAll(/([a-z\d])([A-Z])/g, '$1_$2')
    .replaceAll(/[\s-]+/g, '_')
    .toLowerCase()
    .replaceAll(/[^a-z\d_]/g, '')

  return snake === '' ? fallback : snake
}

type UpdateEnvironment = RequestBody<'/environments/{environment}', 'patch'>

/**
 * A new cluster can stay busy for minutes (a serverless Postgres one has been seen to), and Cloud
 * refuses every attachment until it is done.
 */
const SETTLE_MS = 5000
const SETTLE_TRIES = 36

/**
 * Attaching a database that was created moments ago can come back with "please wait a few
 * seconds" or "already being updated", which is a real answer rather than a rejection — the
 * cluster is still settling. It is retried rather than reported, because there is nothing for
 * anyone to do about it.
 *
 * Everything else has been created by the time this runs, so a failure says how to finish by
 * hand: running the same command again would create all of it a second time.
 */
export async function attachToEnvironment(
  ui: Ui,
  client: CloudClient,
  target: { applicationId: string; environment: { id: string; name: string } },
  body: UpdateEnvironment,
): Promise<void> {
  if (Object.keys(body).length === 0) {
    return
  }

  const { environment } = target

  for (let attempt = 1; ; attempt += 1) {
    try {
      await ui.spin('Updating environment...', async () => {
        await client.PATCH('/environments/{environment}', {
          params: { path: { environment: environment.id } },
          body,
        })
      })

      return
    } catch (error) {
      if (attempt === SETTLE_TRIES || !isStillSettling(error)) {
        throw unattached(error, target, body)
      }

      if (attempt === 1) {
        ui.info('The database is still settling. Waiting for it to finish...')
      }

      await ui.spin('Waiting for the database...', () => sleep(SETTLE_MS))
    }
  }
}

const isStillSettling = (error: unknown): boolean =>
  error instanceof Error &&
  /wait a few seconds|please wait|already being updated|try again shortly/i.test(error.message)

function unattached(
  error: unknown,
  target: { applicationId: string; environment: { id: string; name: string } },
  body: UpdateEnvironment,
): unknown {
  if (!(error instanceof CloudError)) {
    return error
  }

  const flags = [
    body.database_schema_id ? `--database-id=${body.database_schema_id}` : null,
    body.websocket_application_id
      ? `--websocket-application-id=${body.websocket_application_id}`
      : null,
  ].filter((flag) => flag !== null)

  const reason = error.message.replace(/[.\s]*$/, '')

  return new CloudError(
    `Could not attach to environment \`${target.environment.name}\`: ${reason}. Everything else was created. Finish with \`${cloud()} environment:update ${target.environment.id} ${flags.join(' ')} --force\`, then \`${cloud()} deploy ${target.applicationId} ${target.environment.name}\`.`,
    {
      code: error.code,
      exitCode: error.exitCode,
      cause: error,
    },
  )
}
