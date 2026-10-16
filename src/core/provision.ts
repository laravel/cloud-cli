import type { CloudClient } from '../api/client.js'
import type { RequestBody } from '../api/requests.js'
import { asClusterConfig } from '../api/requests.js'
import { byVersion, fetchDatabaseTypes } from './database-types.js'
import { hasPresets, presetNamed, type PresetConfig } from './database-presets.js'
import { CloudError } from './errors.js'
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

export const PRESET_NAMES = ['Dev', 'Prod', 'Scale'] as const

export type PresetName = (typeof PRESET_NAMES)[number]

/** `dev`, `DEV` and `Dev` are the same answer; anything else is not one. */
export function presetFrom(value: string | undefined): PresetName | null {
  const wanted = (value ?? 'dev').toLowerCase()

  return PRESET_NAMES.find((name) => name.toLowerCase() === wanted) ?? null
}

export function databaseWordFrom(
  value: string | undefined,
): { type: string; major?: string } | null {
  const word = (value ?? 'postgres').toLowerCase()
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
    preset: PresetName
    name: string
    region: string
  },
): Promise<DatabaseCluster> {
  const types = await fetchDatabaseTypes(context)
  const type = types.find((candidate) => candidate.type === input.type)

  if (type === undefined || !hasPresets(type.type)) {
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

  const config = presetNamed(type.type, input.preset)

  if (config === undefined) {
    throw new CloudError(`There is no ${input.preset} preset for "${input.type}".`)
  }

  return createCluster(context.client, {
    name: input.name,
    type: type.type,
    version,
    region: input.region as ClusterBody['region'],
    config: asClusterConfig(config as PresetConfig),
  } as ClusterBody)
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

export async function createWebsocketCluster(
  client: CloudClient,
  input: { name: string; region: string; maxConnections: number },
): Promise<WebsocketCluster> {
  const { data } = await client.POST('/websocket-servers', {
    // `type` is required and the API takes exactly one value.
    body: {
      name: input.name,
      type: 'reverb',
      region: input.region as RequestBody<'/websocket-servers', 'post'>['region'],
      max_connections: input.maxConnections,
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
