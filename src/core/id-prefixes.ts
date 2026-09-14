/**
 * How each resolver tells an id from a name. Lifted verbatim from `idPrefix()` on each
 * `app/Resolvers/*Resolver.php` — several are not what the resource is called (`depl-`, `fls-`,
 * `scrt-`, `comm-`, `process-`), and `ws-`/`wsa-` differ by one character, so this is read, never
 * guessed. A wrong prefix fails quietly: the id fetch is skipped and the slower list path still
 * mostly works.
 *
 * Not all of them match reality: a database cluster's id is Neon's, `bold-queen-47039674`, and
 * never starts with `db-`. The PHP has the same prefix and the same outcome — the id fetch is
 * skipped and the list finds it by id anyway — so this is left as it is.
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
  deployment: 'depl-',
  domain: 'domain-',
  environment: 'env-',
  instance: 'inst-',
  secret: 'scrt-',
  websocketApplication: 'wsa-',
  websocketCluster: 'ws-',
} as const

/** A database is identified by a numeric id, so its resolver tests rather than prefixes. */
export const isDatabaseId = (identifier: string): boolean =>
  identifier.trim() !== '' && Number.isFinite(Number(identifier))
