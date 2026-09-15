/**
 * Masking. `reveal` is threaded through as a parameter rather than held in global state, so a
 * serializer can never pick up the wrong setting from somewhere else in the process.
 */

export const MASK = '*****'

const SENSITIVE_KEY_PATTERN = /pass|secret|token|credential|private|dsn|url|uri/i

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key)
}

/** Null passes through, so absence stays distinguishable from a masked secret. */
export function mask(value: string | null, reveal: boolean): string | null {
  if (reveal || value === null) {
    return value
  }

  return MASK
}

/** Keeps the last few characters so tokens for one organization stay tellable apart. */
export function maskWithSuffix(value: string, reveal: boolean, suffix = 4): string {
  if (reveal) {
    return value
  }
  // Code points, deliberately: this ports `mb_substr`, which counts them too. The values here
  // are API tokens, so the rule's grapheme-cluster concern doesn't apply.
  // oxlint-disable-next-line typescript/no-misused-spread
  const characters = [...value]

  if (characters.length <= suffix) {
    return MASK
  }

  return MASK + characters.slice(-suffix).join('')
}

export function maskEnvironmentVariables<T extends { value: string }>(
  items: readonly T[],
  reveal: boolean,
): T[] {
  if (reveal) {
    return [...items]
  }

  return items.map((item) => ({ ...item, value: MASK }))
}

/**
 * Masks any value whose *key* looks sensitive, covering untyped maps like connection details.
 * Two details: null is left alone, and a nested object is recursed into before the key check, so
 * it is traversed rather than replaced wholesale.
 */
export function maskSensitiveKeys<T>(value: T, reveal: boolean): T {
  if (reveal) {
    return value
  }

  return walk(value) as T
}

function walk(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(walk)
  }

  if (typeof value !== 'object' || value === null) {
    return value
  }

  const masked: Record<string, unknown> = {}

  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'object' && item !== null) {
      masked[key] = walk(item)
      continue
    }

    masked[key] = item === null || !isSensitiveKey(key) ? item : MASK
  }

  return masked
}
