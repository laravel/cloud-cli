/**
 * How each resolver tells an id from a name. Several are not what the resource is called
 * (`depl-`, `fls-`, `scrt-`, `comm-`, `process-`), and `ws-`/`wsa-` differ by one character, so
 * these are read off the API, never guessed. A wrong prefix fails quietly: the id fetch is skipped
 * and the slower list path still mostly works.
 *
 * `db-` does not match reality — a database cluster's id is Neon's, `bold-queen-47039674`. Left as
 * it is, because the fallback finds it by id anyway.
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
  scheduledCommand: 'schcmd-',
  secret: 'scrt-',
  websocketApplication: 'wsa-',
  websocketCluster: 'ws-',
} as const

/** A database is identified by a numeric id, so its resolver tests rather than prefixes. */
export const isDatabaseId = (identifier: string): boolean =>
  identifier.trim() !== '' && Number.isFinite(Number(identifier))
