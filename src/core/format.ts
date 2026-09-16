/**
 * Port of `Support/Formatter`, plus the two `Str` helpers the usage tables lean on — and
 * `dateTime`, which the PHP has no equivalent of.
 */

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
 * `Str::plural`. Only ever given these words, so the rule is "add an s" and the irregular cases
 * that a real inflector exists for never arise.
 */
export const plural = (word: string, count: number, prefix = false): string => {
  const inflected = count === 1 ? word : `${word}s`

  return prefix ? `${count} ${inflected}` : inflected
}

/** `Str::limit` — cut to `max` characters, with an ellipsis when anything was cut. */
export const limit = (value: string, max: number): string =>
  value.length <= max ? value : `${value.slice(0, max)}...`

/** `wordwrap` — break on spaces so a long label stacks inside its column instead of widening it. */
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
 * A timestamp as a person reads it: `2026-09-16 08:49:12 UTC`. The PHP prints
 * `toIso8601String()`, which puts a `T` and an offset in a column someone is reading.
 *
 * The shape is the `dateTime` picker's, with seconds: sortable, unambiguous in any locale, and the
 * same order of fields whether you are reading a moment or typing one.
 *
 * Null passes straight through so a `dataList` draws its own dim `—` rather than a green one, and
 * an unparseable value is shown as it arrived rather than swallowed.
 *
 * **UTC, unconverted, and labelled.** Cloud runs in UTC and every timestamp it sends is UTC. The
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
