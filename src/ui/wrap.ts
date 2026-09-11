import stringWidth from 'string-width'
import { graphemes } from './keys.js'

export type WrappedLine = {
  text: string
  /** Where this line starts in the whole value, counted in graphemes. */
  start: number
}

/**
 * Word-wraps a value into visual lines, each an exact slice of it.
 *
 * That is the whole point: a break keeps the space it broke on at the end of the line it leaves,
 * so no character is ever added or removed and a flat cursor offset maps onto a row and column
 * by subtraction. Prompts swaps the break for a newline and then spends `handleUpKey`,
 * `handleDownKey` and `cursorOffset` undoing the damage.
 */
export function wrapLines(value: string, width: number): WrappedLine[] {
  const limit = Math.max(1, width)
  const lines: WrappedLine[] = []
  let offset = 0

  for (const paragraph of value.split('\n')) {
    const characters = graphemes(paragraph)
    let index = 0

    do {
      let taken = 0
      let used = 0
      let lastSpace = -1

      while (index + taken < characters.length) {
        const next = characters[index + taken] ?? ''
        const advance = stringWidth(next) || 1

        if (used + advance > limit) {
          break
        }

        if (next === ' ') {
          lastSpace = taken
        }

        used += advance
        taken += 1
      }

      const wrapped = index + taken < characters.length

      if (wrapped && lastSpace >= 0) {
        taken = lastSpace + 1
      }

      // A single character wider than the line still has to go somewhere.
      if (wrapped && taken === 0) {
        taken = 1
      }

      lines.push({ text: characters.slice(index, index + taken).join(''), start: offset + index })
      index += taken
    } while (index < characters.length)

    // The hard newline itself occupies one position in the value.
    offset += characters.length + 1
  }

  return lines
}

/** The line a cursor sits on. A cursor at a soft break belongs to the line it wrapped onto. */
export function rowAt(lines: readonly WrappedLine[], cursor: number): number {
  let row = 0

  for (const [index, line] of lines.entries()) {
    if (line.start <= cursor) {
      row = index
    }
  }

  return row
}
