/** Port of `Support/Formatter`, plus the two `Str` helpers the usage tables lean on. */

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
