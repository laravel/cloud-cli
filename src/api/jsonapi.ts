import type { components } from './schema.js'

type Schemas = components['schemas']

/**
 * The `id`/`type` constraint is load-bearing: NormalizedLogResource matches the name pattern but
 * is a log line, not an addressable resource — no id, and its `type` is a log category.
 */
export type AnyResource = Extract<
  Schemas[Extract<keyof Schemas, `${string}Resource`>],
  { id: string; type: string }
>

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
