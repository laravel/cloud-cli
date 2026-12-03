import type { CloudPaths } from './client.js'
import type { components } from './schema.js'

/**
 * The closed sets the API takes, named so a command can convert into one deliberately instead of
 * casting the check away.
 *
 * A prompt hands back a `string` — it has to, the value came off a keyboard or a flag — and the
 * request wants one of a fixed list. `oneOf` is where those meet: it narrows when the value is in
 * the list and returns `undefined` when it is not, so a bad `--flag` is caught here rather than
 * by the API. Never reach for `as never` on a body; that switches off the one check that reads
 * the spec.
 */

type Schemas = components['schemas']

/**
 * The body a path and method actually take.
 *
 * Declare it on the object a command assembles: `Record<string, unknown>` is accepted by any
 * all-optional request shape, so a PATCH body typed that way is not checked at all — a misspelled
 * key reaches the API rather than the compiler. Naming the type is what makes the spec load-bearing.
 */
export type RequestBody<
  Path extends keyof CloudPaths,
  Method extends keyof CloudPaths[Path],
> = CloudPaths[Path][Method] extends {
  requestBody?: { content: { 'application/json': infer Body } }
}
  ? Body
  : never

export type Region = Schemas['CloudRegion']
export type CommandStatus = Schemas['CommandStatus']
export type BucketKeyPermission = Schemas['FilesystemKeyPermission']
export type BucketVisibility = Schemas['FilesystemVisibility']
export type BucketJurisdiction = Schemas['FilesystemJurisdiction']
export type DomainVerificationMethod = Schemas['DomainVerificationMethod']
export type DomainRedirect = Schemas['DomainRedirect']
export type DomainCloudflareStrategy = Schemas['DomainCloudflareStrategy']
export type VariablesInsertMethod = Schemas['EnvironmentVariablesInsertMethod']
export type InstanceScalingType = Schemas['InstanceScalingType']
export type InstanceType = Schemas['InstanceType']
export type InstanceSize = Schemas['InstanceSize']
export type CacheEvictionPolicy = Schemas['CacheEvictionPolicy']
export type CacheSize = Schemas['CacheSize']
export type WebsocketServerType = Schemas['WebsocketServerType']
export type WebsocketServerMaxConnection = Schemas['WebsocketServerMaxConnection']

/** Narrows to one of `allowed`, or `undefined` when the value is not in it. */
export function oneOf<T extends string | number>(
  allowed: readonly T[],
  value: string | number | undefined,
): T | undefined {
  return allowed.find((candidate) => candidate === value)
}

/**
 * The one shape the generated types cannot check.
 *
 * A database cluster's `config` is described by the API at run time — `/databases/types` returns
 * a `config_schema` naming each field and its type — so what belongs in it is not knowable here.
 * The spec models it as a union of the engines it knows about, which is a snapshot of the same
 * thing. Confined to this one field: the rest of the request is still checked.
 */
export type DatabaseClusterConfig = NonNullable<Schemas['UpdateDatabaseRequest']['config']>

export const asClusterConfig = (config: Record<string, unknown>): DatabaseClusterConfig =>
  config as DatabaseClusterConfig

/**
 * An instance size the API itself just listed.
 *
 * `/instances/sizes` answers with a bare `string` while `CreateInstanceRequest.size` is an enum of
 * seventy-odd literals — a static snapshot of the same list. Trusting the endpoint over the
 * snapshot is the right way round: hardcoding the literals here would go stale the day a size is
 * added, and the value in hand came from the API a moment ago.
 */
export const asInstanceSize = (size: string): InstanceSize => size as InstanceSize
