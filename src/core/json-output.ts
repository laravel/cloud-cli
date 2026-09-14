import type { JsonValue } from './fields.js'
import { filterByFields } from './fields.js'

/**
 * Compact, uncoloured, newline-terminated — not oclif's pretty-printed and colourised default,
 * which breaks `jq` and diverges from what the PHP CLI emits.
 */
export function writeJson(data: unknown, fields?: string): void {
  const payload =
    fields === undefined || typeof data === 'string'
      ? data
      : filterByFields(data as JsonValue, fields)

  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

export function toJsonPayload(data: unknown): unknown {
  return typeof data === 'string' ? { message: data } : data
}

/** A warning is not a failure, so it goes to stderr under its own key rather than `error`. */
export function writeWarningJson(message: string): void {
  process.stderr.write(`${JSON.stringify({ warning: true, message })}\n`)
}

/** Errors always go to stderr, as single-line JSON, so stdout stays parseable. */
export function writeErrorJson(error: {
  message: string
  code?: string
  fields?: Record<string, string[]>
  values?: Record<string, unknown>
}): void {
  const payload: Record<string, unknown> = { error: true, message: error.message }

  if (error.code) {
    payload.code = error.code
  }

  if (error.fields) {
    payload.errors = error.fields
  }

  if (error.values) {
    payload.values = error.values
  }

  process.stderr.write(`${JSON.stringify(payload)}\n`)
}
