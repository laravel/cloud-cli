/**
 * The spec omits `created_at`/`updated_at` on some resources, but the PHP DTOs read them.
 * Hardcoding null would be stricter than the shipped CLI and would drop the value if the API does
 * send it. Delete a call site once the spec declares the field.
 */

const asRecord = (attributes: unknown): Record<string, unknown> =>
  typeof attributes === 'object' && attributes !== null
    ? (attributes as Record<string, unknown>)
    : {}

export function undeclaredString(attributes: unknown, key: string): string | null {
  const value = asRecord(attributes)[key]

  return typeof value === 'string' ? value : null
}

export function undeclaredRecord(attributes: unknown, key: string): Record<string, unknown> {
  const value = asRecord(attributes)[key]

  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
