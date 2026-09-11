/**
 * A public contract — agents and scripts pass field paths we have already shipped — so this
 * mirrors `BaseCommand::filterByFields` and Laravel's `Arr::dot`/`Arr::undot` rather than being
 * redesigned. Unknown fields are silently ignored, as they are today.
 */

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }
type JsonObject = { [key: string]: JsonValue }

const isPlainObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isRecursable = (value: JsonValue): value is JsonObject | JsonValue[] =>
  typeof value === 'object' && value !== null

/** PHP's `is_numeric`. An env var named `8080` is stripped too, which is why no path reaches it. */
const isNumericSegment = (segment: string): boolean =>
  segment !== '' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(segment)

/** `Arr::dot`: empty arrays and objects are leaves, so a childless key survives filtering. */
export function dot(value: JsonValue, prefix = ''): Record<string, JsonValue> {
  if (!isRecursable(value)) {
    return { [prefix]: value }
  }

  const entries = Array.isArray(value)
    ? value.map((item, index) => [String(index), item] as const)
    : Object.entries(value)

  if (entries.length === 0) {
    return { [prefix]: value }
  }

  const flattened: Record<string, JsonValue> = {}

  for (const [key, child] of entries) {
    Object.assign(flattened, dot(child, prefix === '' ? key : `${prefix}.${key}`))
  }

  return flattened
}

/** `Arr::undot` then `json_encode`: keys of exactly 0..n-1 become an array, anything else stays an object. */
export function undot(flattened: Record<string, JsonValue>): JsonValue {
  // `Arr::undot([])` json_encodes as `[]`, not `{}`, so a filter matching nothing emits `[]`.
  if (Object.keys(flattened).length === 0) {
    return []
  }

  const root: JsonObject = {}

  for (const [path, value] of Object.entries(flattened)) {
    const segments = path.split('.')
    let cursor: JsonObject = root

    for (const [index, segment] of segments.entries()) {
      if (index === segments.length - 1) {
        cursor[segment] = value
        break
      }

      const existing = cursor[segment]
      const child: JsonObject = isPlainObject(existing) ? existing : {}

      cursor[segment] = child
      cursor = child
    }
  }

  return arrayifySequential(root)
}

function arrayifySequential(value: JsonValue): JsonValue {
  if (!isPlainObject(value)) {
    return value
  }

  const converted: JsonObject = {}

  for (const [key, child] of Object.entries(value)) {
    converted[key] = arrayifySequential(child)
  }

  const keys = Object.keys(converted)
  const isList = keys.length > 0 && keys.every((key, index) => key === String(index))

  return isList ? keys.map((key) => converted[key] as JsonValue) : converted
}

/** Numeric segments drop first, which is what makes `--fields=environments.name` reach every element. */
export function matchesRequestedField(dottedKey: string, fields: readonly string[]): boolean {
  const normalized = dottedKey
    .split('.')
    .filter((segment) => !isNumericSegment(segment))
    .join('.')

  return fields.some((field) => normalized === field || normalized.startsWith(`${field}.`))
}

export function pickFields(item: JsonValue, fields: readonly string[]): JsonValue {
  const flattened = dot(item)
  const kept: Record<string, JsonValue> = {}

  for (const [path, value] of Object.entries(flattened)) {
    if (matchesRequestedField(path, fields)) {
      kept[path] = value
    }
  }

  return undot(kept)
}

export function parseFieldList(fields: string): string[] {
  return fields.split(',').map((field) => field.trim())
}

export function filterByFields(data: JsonValue, fields: string): JsonValue {
  const fieldList = parseFieldList(fields)

  return Array.isArray(data)
    ? data.map((item) => pickFields(item, fieldList))
    : pickFields(data, fieldList)
}
