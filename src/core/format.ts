/** Turning values into the shapes a person reads: money, timestamps, durations, truncation. */

export const centsToDollars = (cents: number): string =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function bytes(value: number): string {
  let size = value
  let unit = 0

  while (size >= 1024 && unit < UNITS.length - 1) {
    size /= 1024
    unit += 1
  }

  return `${round(size, 2)} ${UNITS[unit]}`
}

export const gigabytes = (value: number): string => `${round(value, 1)} GB`

/** `round(1.50, 2)` prints as `1.5` in both languages, which is why this returns a string. */
const round = (value: number, places: number): string => {
  const factor = 10 ** places

  return String(Math.round(value * factor) / factor)
}

/**
 * Only ever given these words, so the rule is "add an s" and the irregular cases that a real
 * inflector exists for never arise.
 */
export const plural = (word: string, count: number, prefix = false): string => {
  const inflected = count === 1 ? word : `${word}s`

  return prefix ? `${count} ${inflected}` : inflected
}

/** `a`, `a or b`, `a, b, or c` — for naming the types a setting belongs to. */
export const orList = (items: readonly string[]): string => {
  if (items.length < 3) {
    return items.join(' or ')
  }

  return `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}`
}

/** The ellipsis is added on top of `max`, not fitted inside it. */
export const limit = (value: string, max: number): string =>
  value.length <= max ? value : `${value.slice(0, max)}...`

/** Breaks on spaces, so a long label stacks inside its column instead of widening it. */
export function wrapWords(value: string, width: number): string {
  const lines: string[] = []
  let line = ''

  for (const word of value.split(' ')) {
    if (line === '') {
      line = word
      continue
    }

    if (`${line} ${word}`.length > width) {
      lines.push(line)
      line = word
      continue
    }

    line += ` ${word}`
  }

  if (line !== '') {
    lines.push(line)
  }

  return lines.join('\n')
}

const pad = (value: number): string => String(value).padStart(2, '0')

/**
 * A timestamp as a person reads it: `2026-09-16 08:49:12 UTC`. ISO 8601 belongs on the wire —
 * a `T` and an offset in a column someone is reading is a machine's format in a human's place.
 *
 * The shape is the `dateTime` prompt's, with seconds: sortable, unambiguous in any locale, and the
 * same order of fields whether you are reading a moment or typing one.
 *
 * Null passes straight through so a `dataList` draws its own dim `—` rather than a green one, and
 * an unparseable value is shown as it arrived rather than swallowed.
 *
 * **UTC, unconverted, and labeled.** Cloud runs in UTC and every timestamp it sends is UTC. The
 * one field anyone ever types a moment into — the picker behind `database-restore:create` — works
 * in UTC for that reason, and converting what is read while leaving what is written puts the two
 * out of step: you copy a time out of `command:get` and restore to the wrong hour.
 *
 * Built by hand rather than through `toLocaleString`, whose output shape moves with the runtime's
 * ICU data. `--json` keeps the ISO 8601 the API sent — this is human output only.
 */
export function dateTime(value: string | null): string | null {
  if (value === null) {
    return null
  }

  const at = new Date(value)

  if (Number.isNaN(at.getTime())) {
    return value
  }

  const date = [at.getUTCFullYear(), pad(at.getUTCMonth() + 1), pad(at.getUTCDate())].join('-')
  const time = [at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds()].map(pad).join(':')

  return `${date} ${time} UTC`
}

/**
 * Seconds up to a minute, minutes up to an hour, and so on: `[limit, size, name]`, first match
 * wins. Anything past the last one is years.
 */
const INTERVALS = [
  [60, 1, 'second'],
  [3600, 60, 'minute'],
  [86_400, 3600, 'hour'],
  [2_592_000, 86_400, 'day'],
  [31_536_000, 2_592_000, 'month'],
] as const satisfies readonly (readonly [number, number, string])[]

const YEARS = [0, 31_536_000, 'year'] as const

/** `4 minutes ago`, `in 30 minutes`, `just now`. */
export function relativeTime(at: Date, now: Date): string {
  const seconds = Math.round((now.getTime() - at.getTime()) / 1000)
  const magnitude = Math.abs(seconds)

  if (magnitude < 45) {
    return 'just now'
  }

  const [, size, name] = INTERVALS.find(([limit]) => magnitude < limit) ?? YEARS
  const count = Math.round(magnitude / size)
  const words = `${count} ${plural(name, count)}`

  return seconds < 0 ? `in ${words}` : `${words} ago`
}

/**
 * A timestamp for a `dataList`: the moment, with how long ago it was trailing dim behind it.
 *
 * The absolute value is the fact; the relative one is usually the question — whether a deployment
 * finished before or after something else is a subtraction nobody should be doing in their head.
 * It goes in the suffix because that is already the grammar for a qualifier here, the way an id
 * trails a name.
 *
 * Detail views only. A table column would have to carry both in one cell and neither would fit.
 */
export function timestamp(
  value: string | null,
  now: Date = new Date(),
): readonly (readonly [string, string?])[] | null {
  const absolute = dateTime(value)

  if (value === null || absolute === null) {
    return null
  }

  const at = new Date(value)

  return Number.isNaN(at.getTime()) ? [[absolute]] : [[absolute, relativeTime(at, now)]]
}

/**
 * Seconds from `startedAt` to `finishedAt`, or to now while whatever it is has not finished.
 *
 * Deployments and commands both carry the pair, and having the arithmetic twice is how one of them
 * ends up rounding differently from the other.
 */
export function elapsedSeconds(
  startedAt: string | null,
  finishedAt: string | null,
  now: Date = new Date(),
): number {
  if (startedAt === null) {
    return 0
  }

  const started = Date.parse(startedAt)
  const ended = finishedAt === null ? now.getTime() : Date.parse(finishedAt)

  return Number.isFinite(started) && Number.isFinite(ended) ? (ended - started) / 1000 : 0
}

/**
 * Minutes and seconds, minutes-within-the-hour: something that somehow ran past an hour reads
 * `03:07`, not `63:07`. Nothing here takes an hour, and the monitor's column is sized for two
 * fields.
 */
export function duration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))

  return `${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}`
}

/**
 * A passed-through record as `key  value` lines, for a `dataList` row that has to show one.
 *
 * `cache:get`, `database-cluster:get` and `websocket-application:get` all carry a connection or a
 * secret that is masked *so that it can be shown* — mask by key first, then format.
 */
export const recordLines = (record: Record<string, unknown>): string[] =>
  Object.entries(record).map(([key, value]) => `${key}  ${String(value)}`)
