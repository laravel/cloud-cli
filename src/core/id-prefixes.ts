/**
 * How each resolver tells an id from a name. Several are not what the resource is called
 * (`depl-`, `fls-`, `scrt-`, `comm-`, `process-`), and `ws-`/`wsa-` differ by one character, so
 * these are read off the API, never guessed. A wrong prefix fails quietly: the id fetch is skipped
 * and the slower list path still mostly works.
 */

export const ID_PREFIX = {
  application: 'app-',
  backgroundProcess: 'process-',
  bucket: 'fls-',
  bucketKey: 'flsk-',
  cache: 'cache-',
  command: 'comm-',
  databaseCluster: 'db-',
  databaseSnapshot: 'snap-',
  databaseUser: 'dbu-',
  deployment: 'depl-',
  domain: 'domain-',
  environment: 'env-',
  instance: 'inst-',
  modelGatewayKey: 'mgk-',
  queuedDeployment: 'qdepl-',
  scheduledCommand: 'schcmd-',
  secret: 'scrt-',
  websocketApplication: 'wsa-',
  websocketCluster: 'ws-',
} as const

/**
 * A database cluster's id is `db-` plus a UUID, or for some Serverless Postgres clusters Neon's own:
 * `bold-queen-47039674`. Cloud still creates both. Since clusters are found by `filter[name]`, an
 * id this misses is searched as a name and never found.
 */
export const isDatabaseClusterId = (identifier: string): boolean =>
  identifier.startsWith(ID_PREFIX.databaseCluster) || /^[a-z]+-[a-z]+-\d{8}$/.test(identifier)

/** A database is identified by a numeric id, so its resolver tests rather than prefixes. */
export const isDatabaseId = (identifier: string): boolean =>
  identifier.trim() !== '' && Number.isFinite(Number(identifier))
