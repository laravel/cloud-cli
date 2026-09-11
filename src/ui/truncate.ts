import stringWidth from 'string-width'

/** Display width, not code units, or a CJK value overflows whatever is measuring it. */
export function truncate(value: string, max: number): string {
  if (stringWidth(value) <= max) {
    return value
  }

  if (max <= 1) {
    return '…'.slice(0, Math.max(0, max))
  }

  let clipped = ''

  for (const character of value) {
    if (stringWidth(clipped + character) > max - 1) {
      break
    }

    clipped += character
  }

  return `${clipped}…`
}
