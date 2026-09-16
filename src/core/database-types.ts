import type { ResolverContext } from './resolvers.js'

/**
 * What a database cluster can be. `configSchema` is the interesting part: the API describes each
 * type's settings, and both `database-cluster:create` and `:update` build their prompts from it
 * rather than hard-coding a field list per engine.
 */

export type DatabaseConfigField = {
  name: string
  type: string
  required: boolean
  description?: string | undefined
  min?: number | undefined
  max?: number | undefined
  choices: readonly string[]
  example?: string | undefined
}

export type DatabaseType = {
  type: string
  label: string
  versions: readonly string[]
  regions: readonly string[]
  configSchema: readonly DatabaseConfigField[]
}

/**
 * One field of a type's config schema, off the wire.
 *
 * Exported so a test checks what production actually does rather than its own copy of it. The
 * first version of `database-presets.test.ts` reimplemented this mapping, coerced the choices on
 * the way past, and passed while the real one was comparing a string with a number.
 */
export function toConfigField(field: {
  name: string
  type: string
  required: boolean
  description?: string | undefined
  min?: number | undefined
  max?: number | undefined
  enum?: readonly (string | number)[] | undefined
  example?: string | undefined
}): DatabaseConfigField {
  return {
    name: field.name,
    type: field.type,
    required: field.required,
    description: field.description,
    min: field.min,
    max: field.max,
    // `enum` is a reserved word, and an empty list reads better than an absent one. Mapped through
    // `String` because the spec types these as strings and the API sends numbers for the compute
    // units — `[0.25, 0.5, 1, …]` — so an uncoerced `includes` never matches.
    choices: (field.enum ?? []).map(String),
    example: field.example,
  }
}

export async function fetchDatabaseTypes(context: ResolverContext): Promise<DatabaseType[]> {
  const { data } = await context.client.GET('/databases/types')

  return (data?.data ?? []).map((type) => ({
    type: type.type,
    label: type.label,
    versions: [...type.versions],
    regions: [...type.regions],
    configSchema: type.config_schema.map(toConfigField),
  }))
}

/** `cu_min` is the one name that does not survive being sentence-cased. */
export const configFieldLabel = (name: string): string => {
  if (name === 'cu_min' || name === 'cu_max') {
    return name === 'cu_min' ? 'CU min' : 'CU max'
  }

  const spaced = name.replaceAll('_', ' ')

  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** The API is strict about types inside `config`, and every prompt hands back a string. */
export const coerceConfigValue = (field: DatabaseConfigField, value: unknown): unknown => {
  switch (field.type) {
    case 'integer': {
      return Math.trunc(Number(value))
    }
    case 'number': {
      return Number(value)
    }
    case 'boolean': {
      return typeof value === 'boolean' ? value : value === 'true' || value === '1'
    }
    default: {
      return value
    }
  }
}

/**
 * Newest last, by comparing the dotted numbers rather than trusting the order they arrived in.
 *
 * `/databases/types` happens to send them oldest first, but nothing says so: the spec types the
 * field `list<string>` and the API carries no ordering signal. Relying on that would make the
 * default version silently wrong the day it changed, with nothing failing — you would just get
 * Postgres 16 instead of 18. Values seen so far are `8.0`, `8.4`, `16`, `17`, `18`.
 */
export function byVersion(a: string, b: string): number {
  const parts = (value: string) => value.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const [left, right] = [parts(a), parts(b)]

  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)

    if (difference !== 0) {
      return difference
    }
  }

  return 0
}

/**
 * Whether a cluster of this type keeps point-in-time history at all.
 *
 * MySQL does not: its `retention_days` governs snapshots, and the API rejects a `restore_time`
 * for it outright. Every other type does.
 *
 * Mirrored from `DatabaseType::supportsPitr()` in the Cloud app, because the public API does not
 * say — `supports_pitr` and `earliest_restore_time` are both on the Dashboard resource only. Worth
 * asking for on the public resource; until then this is a rule that can drift, and the API stays
 * the authority.
 */
export const supportsPointInTime = (type: string): boolean => type !== 'laravel_mysql'
