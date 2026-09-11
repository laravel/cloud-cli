/**
 * Masking for `--json` output.
 *
 * Port of `App\Support\SensitiveValues` plus the four `App\Dto\Transformers\Mask*` transformers.
 * The PHP drives these off a global static (`SensitiveValues::$reveal`) because Spatie
 * transformers get no context; here `reveal` is an explicit parameter instead.
 */

export const MASK = '*****'

const SENSITIVE_KEY_PATTERN = /pass|secret|token|credential|private|dsn|url|uri/i

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key)
}

/** `SensitiveValues::mask` — null passes through so absence stays distinguishable from a secret. */
export function mask(value: string | null, reveal: boolean): string | null {
  if (reveal || value === null) {
    return value
  }

  return MASK
}

/**
 * `SensitiveValues::maskWithSuffix` — keeps the last few characters so tokens for the same
 * organization stay tellable apart. Uses code points, matching `mb_substr`.
 */
export function maskWithSuffix(value: string, reveal: boolean, suffix = 4): string {
  if (reveal) {
    return value
  }
  // Code points, deliberately: this ports PHP's `mb_substr`, which counts code points too. The
  // rule's concern about splitting grapheme clusters applies equally to the CLI we're matching,
  // and the values masked here are API tokens.
  // oxlint-disable-next-line typescript/no-misused-spread
  const characters = [...value]

  if (characters.length <= suffix) {
    return MASK
  }

  return MASK + characters.slice(-suffix).join('')
}

/** `MaskEnvironmentVariables` — replaces each item's `value`, leaving `key` visible. */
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
 * `MaskSensitiveKeys` — walks a nested structure masking any value whose *key* looks sensitive.
 * This is what covers untyped maps like a database cluster's connection details.
 *
 * Two details from the PHP: a null value is left alone, and a nested array is recursed into
 * before the key check, so an object under a sensitive key is traversed rather than replaced.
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
