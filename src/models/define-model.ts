import type { IncludedResource, ResourceOfType, ResourceType } from '../api/jsonapi.js'

type Decrement = [never, 0, 1, 2, 3, 4]

type Leaf = string | number | boolean | null | undefined

/**
 * Every `--fields` path a model exposes. Arrays contribute their element's paths without an
 * index, since the picker strips numeric segments. Depth is capped so the type terminates on the
 * circular models — an Environment has an Application, which has Environments.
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

export type TopLevelField<T> = keyof T & string

export type Model<T, Type extends ResourceType> = {
  readonly resourceType: Type
  readonly fields: readonly string[]
  /**
   * The strategy differs by field — whole value, value-by-key, suffix-preserving — so this is a
   * function rather than a list of paths. Must delegate to nested models.
   */
  mask(value: T, reveal: boolean): T
  /** False when the definition left `mask` out, so the identity default stands in for it. */
  readonly masks: boolean
  readonly defaultIncludes: readonly string[]
  fromResource: (resource: ResourceOfType<Type>, included?: readonly IncludedResource[]) => T
}

type ModelDefinition<T, Type extends ResourceType> = {
  resourceType: Type
  fields: readonly FieldPath<T>[]
  mask?: (value: T, reveal: boolean) => T
  defaultIncludes?: readonly string[]
  fromResource: (resource: ResourceOfType<Type>, included?: readonly IncludedResource[]) => T
}

/**
 * Curried so `T` is explicit while the field literals stay inferred — that is what lets `fields`
 * be checked against `FieldPath<T>`, so a typo fails the build instead of silently dropping out
 * of `--fields` and the help text.
 */
export function defineModel<T>() {
  return <Type extends ResourceType>(definition: ModelDefinition<T, Type>): Model<T, Type> => ({
    resourceType: definition.resourceType,
    fields: definition.fields,
    mask: definition.mask ?? ((value) => value),
    masks: definition.mask !== undefined,
    defaultIncludes: definition.defaultIncludes ?? [],
    fromResource: definition.fromResource,
  })
}

/** `mask` takes `never` so any concrete `Model<T, …>` stays assignable despite `T` being contravariant. */
export type AnyModel = {
  readonly fields: readonly string[]
  readonly defaultIncludes: readonly string[]
  mask(value: never, reveal: boolean): unknown
}

export function fromResources<T, Type extends ResourceType>(
  model: Model<T, Type>,
  resources: readonly ResourceOfType<Type>[],
  included?: readonly IncludedResource[],
): T[] {
  return resources.map((resource) => model.fromResource(resource, included))
}
