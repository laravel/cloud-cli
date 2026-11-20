import type { components } from './schema.js'

type Schemas = components['schemas']

/**
 * A resource has an id and a `type` the spec pins to a literal. Both halves are load-bearing:
 * `NormalizedLogResource` matches the name pattern but is a log line with no id, and
 * `ManagedQueueFailedJobResource` declares `type` as a bare `string`, which would widen every
 * other member's `type` to `string` and collapse `ResourceOfType` to `never` for all of them.
 */
type Addressable<T> = T extends { id: string; type: infer Type }
  ? string extends Type
    ? never
    : T
  : never

export type AnyResource = Addressable<Schemas[Extract<keyof Schemas, `${string}Resource`>]>

export type ResourceOfType<T extends string> = Extract<AnyResource, { type: T }>

export type ResourceType = AnyResource['type']

export type ResourceIdentifier = { id: string; type: string }

/**
 * All a side-loaded resource is used for here: matching on type and id. Every endpoint declares
 * its own `included` union and they differ in ways nothing downstream cares about, so this is
 * what the model layer takes — `resolveIncluded` casts to the real resource once it has matched,
 * which it has to do regardless.
 */
export type IncludedResource = { id: string; type: string }

/**
 * Endpoints carry their own copy of a resource's shape, and under `exactOptionalPropertyTypes`
 * two copies are not assignable to one another even when both resolve from the same `$ref` —
 * `FilesystemResource` is one. `EnvironmentResource` is another: the spec types `pull_request` as
 * bare `null`, and openapi-fetch's `Readable` drops a key whose `NonNullable` is `never`, so the
 * response copy loses it while the schema keeps it. A model reads `attributes` and `relationships` and nothing else,
 * so the difference is real to the compiler and to nobody else. Narrow on purpose: it keeps the
 * `type` literal, so passing a resource to the wrong model is still a build error.
 */
export const sameResource = <T extends ResourceType>(resource: {
  id: string
  type: T
}): ResourceOfType<T> => resource as ResourceOfType<T>

export type ToOne = { data: ResourceIdentifier | null }
export type ToMany = { data: ResourceIdentifier[] }

/** `included` is only populated for the relationships named in the request's `include`. */
export type Document<R> = {
  data: R
  included?: readonly IncludedResource[]
  links?: { first?: string; last?: string; prev?: string; next?: string }
  meta?: Record<string, unknown>
}

export type CollectionDocument<R> = Document<R[]>

export function relationshipId(relationship: ToOne | undefined): string | null {
  return relationship?.data?.id ?? null
}

export function relationshipIds(relationship: ToMany | undefined): string[] {
  const data = relationship?.data

  return Array.isArray(data) ? data.map((identifier) => identifier.id) : []
}

/** Matching on id *and* type: ids are only unique within a type, and `included` mixes types. */
export function resolveIncluded<T extends ResourceType>(
  included: readonly IncludedResource[] | undefined,
  relationship: ToOne | undefined,
  type: T,
): ResourceOfType<T> | null {
  const id = relationshipId(relationship)

  if (id === null || included === undefined) {
    return null
  }

  const match = included.find((resource) => resource.type === type && resource.id === id)

  return (match as ResourceOfType<T> | undefined) ?? null
}

export function resolveIncludedCollection<T extends ResourceType>(
  included: readonly IncludedResource[] | undefined,
  relationship: ToMany | undefined,
  type: T,
): ResourceOfType<T>[] {
  const ids = new Set(relationshipIds(relationship))

  if (ids.size === 0 || included === undefined) {
    return []
  }

  return included.filter(
    (resource): resource is ResourceOfType<T> => resource.type === type && ids.has(resource.id),
  )
}
