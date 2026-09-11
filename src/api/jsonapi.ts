import type { components } from './schema.js'

type Schemas = components['schemas']

/**
 * Every identified `*Resource` schema in the spec, e.g. ApplicationResource | EnvironmentResource.
 *
 * The `id`/`type` constraint is load-bearing: NormalizedLogResource also matches the name pattern
 * but is a log line, not an addressable resource — it has no id and its `type` is a log category.
 */
export type AnyResource = Extract<
  Schemas[Extract<keyof Schemas, `${string}Resource`>],
  { id: string; type: string }
>

/** The resource schema whose discriminator is `T`, e.g. ResourceOfType<'organizations'>. */
export type ResourceOfType<T extends string> = Extract<AnyResource, { type: T }>

/** The `type` discriminator of every resource the API can return. */
export type ResourceType = AnyResource['type']

export type ResourceIdentifier = { id: string; type: string }

export type ToOne = { data: ResourceIdentifier | null }
export type ToMany = { data: ResourceIdentifier[] }

/**
 * A JSON:API document. `included` is a flat bag of sideloaded resources that relationships point
 * into by id; the API only populates it for the relationships named in the request's `include`.
 */
export type Document<R> = {
  data: R
  included?: readonly AnyResource[]
  links?: { first?: string; last?: string; prev?: string; next?: string }
  meta?: Record<string, unknown>
}

export type CollectionDocument<R> = Document<R[]>

/** The id of a to-one relationship, or null when absent or explicitly null. */
export function relationshipId(relationship: ToOne | undefined): string | null {
  return relationship?.data?.id ?? null
}

/** The ids of a to-many relationship, in the order the API returned them. */
export function relationshipIds(relationship: ToMany | undefined): string[] {
  const data = relationship?.data

  return Array.isArray(data) ? data.map((identifier) => identifier.id) : []
}

/**
 * The sideloaded resource a to-one relationship points at, or null when it wasn't included.
 *
 * Matching on both id and type is deliberate: ids are only unique within a type, and `included`
 * mixes types in one array.
 */
export function resolveIncluded<T extends ResourceType>(
  included: readonly AnyResource[] | undefined,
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

/** The sideloaded resources a to-many relationship points at. Missing ones are skipped. */
export function resolveIncludedCollection<T extends ResourceType>(
  included: readonly AnyResource[] | undefined,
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
