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
 * by subtraction. Swapping the break for a newline instead costs you that, and every cursor
 * movement has to undo it.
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

/**
 * Line breaking for prose, which knows what it must not break.
 *
 * `wrapLines` above is for an editable value: it breaks on characters so a cursor offset maps
 * back onto a row and column. Prose has no cursor and a different problem — Ink hands a `<Text>`
 * to `wrap-ansi` at `hard: true`, so anything longer than the line is cut through the middle and
 * a URL or a `php artisan` command cannot be copied out of the terminal in one piece. Nesting a
 * `<Text>` around it does not help: Ink flattens Text children into one string before wrapping,
 * so there is nowhere to opt out.
 *
 * So prose breaks on tokens. A span that must stay whole is one token however long it is, and
 * lands on a line of its own rather than being cut. Two things are atomic, and neither needs a
 * new argument at the call site:
 *
 * - **A backtick pair**, which already means "this is code" everywhere in this CLI and already
 *   renders cyan. Marking something up and asking for it to stay whole are the same intent.
 * - **Anything that looks like a URL**, because nobody writes one meaning for it to be broken.
 */

/** A backtick pair, or a bare URL. Capturing, so `split` keeps the matches. */
const ATOMIC = String.raw`(\x60[^\x60]*\x60|(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+)`

const isAtomic = (token: string): boolean => new RegExp(ATOMIC, 'i').test(token)

/**
 * Whitespace-separated words, with anything atomic kept whole.
 *
 * **Adjacency survives the split.** Splitting on the atomic pattern cuts the string either side of
 * a match, so the punctuation that followed one started a part of its own — and rejoining with
 * spaces turned ``run `cloud deploy`, then`` into ``run `cloud deploy` , then``. A part that does
 * not begin with whitespace is a continuation of the token before it, not a new one.
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  /** Whether the next token continues the last one rather than starting a new one. */
  let joined = false

  const push = (token: string, continues: boolean): void => {
    const last = tokens.length - 1

    if (continues && last >= 0) {
      tokens[last] = `${tokens[last] ?? ''}${token}`

      return
    }

    tokens.push(token)
  }

  for (const part of text.split(new RegExp(ATOMIC, 'gi'))) {
    if (part === undefined || part === '') {
      continue
    }

    if (isAtomic(part)) {
      push(part, joined)
      joined = true

      continue
    }

    const words = part.split(/\s+/).filter((word) => word !== '')

    for (const [index, word] of words.entries()) {
      push(word, index === 0 && joined && !/^\s/.test(part))
    }

    joined = words.length > 0 && !/\s$/.test(part)
  }

  return tokens
}

/**
 * Greedy wrap to `width`, keeping atomic tokens whole.
 *
 * A token wider than the whole line still gets its own line: Ink breaks it there as a last
 * resort, which beats a sentence with a URL chopped through the middle of it. Explicit newlines
 * are honored — each paragraph is wrapped on its own.
 */
export function wrapProse(text: string, width: number): string[] {
  return text.split('\n').flatMap((paragraph) => wrapParagraph(paragraph, width))
}

function wrapParagraph(text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''

  for (const token of tokenize(text)) {
    if (line === '') {
      line = token

      continue
    }

    if (stringWidth(`${line} ${token}`) <= width) {
      line = `${line} ${token}`

      continue
    }

    lines.push(line)
    line = token
  }

  // An empty paragraph is a blank line someone put there on purpose.
  return line === '' ? [''] : [...lines, line]
}

/**
 * The width of the widest thing in `text` that cannot be broken.
 *
 * What a block needs if nothing in it is to be cut. Blocks share a measure so they keep a rhythm
 * down the timeline, and that measure is the right one almost always — but a URL longer than it
 * has to be cut to fit, and half a URL cannot be copied. A caller compares this against the width
 * it was going to use.
 */
export const longestToken = (text: string): number =>
  Math.max(
    0,
    ...text.split('\n').flatMap((line) => tokenize(line).map((token) => stringWidth(token))),
  )

/**
 * Tabs as spaces, to the next stop from the start of the line.
 *
 * A terminal draws a tab out to its own stops, which are counted from the screen's edge rather
 * than the box's, while `string-width` counts one as nothing and `wrapLines` as one column. Left
 * in, a tabbed line measures short and runs through the right border. Four columns, not a
 * terminal's eight: inside a box the width is worth more than matching where the output came from.
 */
export function expandTabs(text: string, stop = 4): string {
  return text
    .split('\n')
    .map((line) => {
      let column = 0
      let out = ''

      for (const character of line) {
        if (character === '\t') {
          const pad = stop - (column % stop)

          out += ' '.repeat(pad)
          column += pad

          continue
        }

        out += character
        column += stringWidth(character)
      }

      return out
    })
    .join('\n')
}
