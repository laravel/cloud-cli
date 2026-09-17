import type { FieldPath } from './define-model.js'
import type { EnvironmentLog, LogLevel, LogType } from './types.js'

/**
 * Hand-rolled rather than a `defineModel`, because logs are the one endpoint that is not JSON:API.
 * `GET /environments/{environment}/logs` answers with a flat `data` array and a `meta.cursor` —
 * no resource type, no id, no relationships — so there is nothing for `fromResource` to take.
 */

const FIELDS = [
  'message',
  'level',
  'type',
  'loggedAt',
  'data',
] as const satisfies readonly FieldPath<EnvironmentLog>[]

export const EnvironmentLogModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (log: EnvironmentLog): EnvironmentLog => log,
}

const LEVELS = new Set<string>(['info', 'warning', 'error', 'debug'])
const TYPES = new Set<string>(['access', 'application', 'exception', 'system'])

export function fromEntry(entry: {
  message?: string
  level?: string
  type?: string
  logged_at?: string
  data?: unknown
}): EnvironmentLog {
  return {
    message: entry.message ?? '',
    // The enums are closed and the API is the one filling them, but a value outside the set would
    // otherwise reach a colour table keyed on it and render as `undefined`.
    level: LEVELS.has(entry.level ?? '') ? (entry.level as LogLevel) : 'info',
    type: TYPES.has(entry.type ?? '') ? (entry.type as LogType) : 'application',
    loggedAt: entry.logged_at ?? '',
    data:
      typeof entry.data === 'object' && entry.data !== null && !Array.isArray(entry.data)
        ? (entry.data as Record<string, unknown>)
        : null,
  }
}

/** `LogLevel::color()`. Level is severity, so it takes the colours severity already has here. */
export const levelColor = (level: LogLevel): string =>
  ({ info: 'green', warning: 'yellow', error: 'red', debug: 'blue' })[level]

/** `LogType::color()`. */
export const typeColor = (type: LogType): string =>
  ({ access: 'cyan', application: 'green', exception: 'red', system: 'blue' })[type]

/** Both enums label by upper-casing the value. */
export const logLabel = (value: LogLevel | LogType): string => value.toUpperCase()

const read = (log: EnvironmentLog, key: string): unknown => log.data?.[key]

const text = (log: EnvironmentLog, key: string): string | null => {
  const value = read(log, key)

  return typeof value === 'string' && value !== '' ? value : null
}

const count = (log: EnvironmentLog, key: string): number | null => {
  const value = read(log, key)

  return typeof value === 'number' ? value : null
}

/** `GET /checkout · 200 · 12ms`, the whole of what an access log has to say. */
export function accessSummary(log: EnvironmentLog): string {
  const status = count(log, 'status')
  const duration = count(log, 'duration_ms')

  return [
    [text(log, 'method'), text(log, 'path')].filter((part) => part !== null).join(' '),
    // A zero status is the PHP's "no status", not a real one.
    status === null || status === 0 ? null : String(status),
    duration === null ? null : `${duration}ms`,
  ]
    .filter((part) => part !== null && part !== '')
    .join(' · ')
}

/** `RuntimeException (500)`, which is the part of an exception the message does not carry. */
export function exceptionSummary(log: EnvironmentLog): string | null {
  const thrown = text(log, 'class')
  const code = count(log, 'code')

  if (thrown === null) {
    return null
  }

  return code === null || code === 0 ? thrown : `${thrown} (${code})`
}

export const channelOf = (log: EnvironmentLog): string | null => text(log, 'channel')

/**
 * A message that is itself JSON, pretty-printed.
 *
 * The API hands application logs through as whatever the handler wrote, which for the JSON
 * formatter is a whole encoded record on one line. The PHP does the same and it is the difference
 * between a readable log and a 2,000-character line.
 */
export function readableMessage(message: string): string {
  const trimmed = message.trim()

  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return message
  }

  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2)
  } catch {
    return message
  }
}
