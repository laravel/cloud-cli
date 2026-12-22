import { padEnd, paint, width, type Style } from '@laravel/baton/components'
import { printable, raw, RawString } from '@laravel/baton/utils'

/**
 * One line from differently styled pieces, cut to fit with an ellipsis where it would overflow.
 *
 * Baton's `truncate` measures plain text, and cutting a line after it is styled would split an escape
 * sequence; so each piece is measured and cut before it is painted. A plain string is unstyled
 * text, a tuple is text and its style, and a `RawString` is something already painted — a glyph —
 * which is kept whole or dropped, never cut.
 */
export type Span = string | RawString | readonly [string, Style]

// A newline inside a line makes the frame taller than Baton counts, so each redraw leaves rows behind.
const textOf = (span: Span): string =>
  span instanceof RawString
    ? span.value
    : printable(typeof span === 'string' ? span : span[0]).replace(/\s*\n\s*/g, ' ')

const styleOf = (span: Span): Style =>
  typeof span === 'string' || span instanceof RawString ? {} : span[1]

export function line(spans: readonly Span[], columns: number): string {
  const total = spans.reduce((sum, span) => sum + width(textOf(span)), 0)

  if (total <= columns) {
    return spans.map((span) => paint(raw(textOf(span)), styleOf(span))).join('')
  }

  let budget = Math.max(0, columns - 1)
  let out = ''

  for (const span of spans) {
    const text = textOf(span)
    const size = width(text)

    if (size <= budget) {
      out += paint(raw(text), styleOf(span))
      budget -= size

      continue
    }

    if (!(span instanceof RawString)) {
      out += paint(raw(take(text, budget)), styleOf(span))
    }

    break
  }

  return `${out}…`
}

/** As much of `text` from the start as fits in `columns`. */
function take(text: string, columns: number): string {
  let taken = ''

  for (const character of text) {
    if (width(taken + character) > columns) {
      break
    }

    taken += character
  }

  return taken
}

/** `left` at the start of the line and `right` flush with its end, the way a header splits. */
export const spread = (left: string, right: string, columns: number): string =>
  `${padEnd(left, columns - width(right))}${right}`
