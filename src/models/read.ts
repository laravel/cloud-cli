/**
 * Readers for attributes the spec omits but the PHP DTOs still read with `?? null`.
 *
 * `DeploymentResource` and `EnvironmentResource` declare no `created_at`/`updated_at`, yet
 * `Deployment::createFromResponse` and `Environment::createFromResponse` both read them. Hardcoding
 * null here would be stricter than the shipped CLI and would drop the value if the API does send
 * it, so read through defensively instead. Delete a call site once the spec declares the field and
 * the generated type covers it.
 */

const asRecord = (attributes: unknown): Record<string, unknown> =>
  typeof attributes === 'object' && attributes !== null
    ? (attributes as Record<string, unknown>)
    : {}

/** An undeclared string attribute, or null when absent or the wrong type. */
export function undeclaredString(attributes: unknown, key: string): string | null {
  const value = asRecord(attributes)[key]

  return typeof value === 'string' ? value : null
}

/** An undeclared object attribute, or `{}` when absent. */
export function undeclaredRecord(attributes: unknown, key: string): Record<string, unknown> {
  const value = asRecord(attributes)[key]

  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
