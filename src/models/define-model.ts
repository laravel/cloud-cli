import type { AnyResource, ResourceOfType, ResourceType } from '../api/jsonapi.js'

type Decrement = [never, 0, 1, 2, 3, 4]

type Leaf = string | number | boolean | null | undefined

/**
 * Every `--fields` path a model exposes, e.g. 'name' | 'organization' | 'organization.slug'.
 *
 * Arrays contribute their element's paths without an index, because the picker strips numeric
 * segments — `environments.name` is what reaches into every element. Depth is capped so the type
 * terminates on the circular models (an Environment has an Application, which has Environments).
 */
export type FieldPath<T, Depth extends number = 3> = [Depth] extends [never]
  ? never
  : T extends readonly (infer Element)[]
    ? FieldPath<Element, Decrement[Depth]>
    : T extends Leaf
      ? never
      : T extends object
        ? {
            [Key in keyof T & string]:
              | Key
              | `${Key}.${FieldPath<NonNullable<T[Key]>, Decrement[Depth]>}`
          }[keyof T & string]
        : never

/** Where a model's own keys sit — the top level of `FieldPath`, used for the help text. */
export type TopLevelField<T> = keyof T & string

export type Model<T, Type extends ResourceType> = {
  /** The JSON:API `type` discriminator this model is built from. */
  readonly resourceType: Type
  /** Every path `--fields` accepts, in the order the help text lists them. */
  readonly fields: readonly string[]
  /**
   * Masks sensitive values for `--json` output. Replaces the per-property Spatie transformers;
   * the strategy differs by field (whole value, value-by-key, suffix-preserving), so it's a
   * function rather than a list of paths. Must delegate to nested models.
   */
  mask(value: T, reveal: boolean): T
  /** Relationships requested via `?include=` when the caller asks for none specifically. */
  readonly defaultIncludes: readonly string[]
  fromResource: (resource: ResourceOfType<Type>, included?: readonly AnyResource[]) => T
}

type ModelDefinition<T, Type extends ResourceType> = {
  resourceType: Type
  fields: readonly FieldPath<T>[]
  mask?: (value: T, reveal: boolean) => T
  defaultIncludes?: readonly string[]
  fromResource: (resource: ResourceOfType<Type>, included?: readonly AnyResource[]) => T
}

/**
 * Declares a model. Curried so `T` is given explicitly while the field literals stay inferred,
 * which is what lets `fields` be checked against `FieldPath<T>` — a typo or a renamed property
 * fails the build instead of silently dropping out of `--fields` and the help text.
 */
export function defineModel<T>() {
  return <Type extends ResourceType>(definition: ModelDefinition<T, Type>): Model<T, Type> => ({
    resourceType: definition.resourceType,
    fields: definition.fields,
    mask: definition.mask ?? ((value) => value),
    defaultIncludes: definition.defaultIncludes ?? [],
    fromResource: definition.fromResource,
  })
}

/**
 * A model with its value type erased — what the base command holds when it only needs to mask and
 * to know the field list. `mask` takes `never` so any concrete `Model<T, …>` remains assignable
 * despite `T` sitting in a contravariant position.
 */
export type AnyModel = {
  readonly fields: readonly string[]
  readonly defaultIncludes: readonly string[]
  mask(value: never, reveal: boolean): unknown
}

/** Maps a collection document's resources through a model. */
export function fromResources<T, Type extends ResourceType>(
  model: Model<T, Type>,
  resources: readonly ResourceOfType<Type>[],
  included?: readonly AnyResource[],
): T[] {
  return resources.map((resource) => model.fromResource(resource, included))
}
