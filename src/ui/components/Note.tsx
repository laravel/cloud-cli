import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'
import { Prose } from './Prose.js'

/**
 * A status block: a glyph in the rail, the message beside it.
 *
 * The message wraps to a measure rather than to the terminal, the same width every box takes, so
 * a paragraph on a wide terminal stays readable instead of running the whole screen — and a run
 * reads as one column of text whether it is drawing notes or boxes.
 */

export type NoteType = 'success' | 'info' | 'warning' | 'error'

const NOTES = {
  // No colour on the text: `info` carries instructions — "add this to your ~/.zshrc" — and prose
  // belongs in the reader's own foreground. Green is for values, and it was making `info` and
  // `success` read as the same kind of thing.
  info: { symbol: glyph.dot, color: undefined },
  success: { symbol: glyph.success, color: 'green' },
  warning: { symbol: glyph.warning, color: 'yellow' },
  error: { symbol: glyph.failure, color: 'red' },
} as const

export function Note({ message, type, width }: { message: string; type: NoteType; width: number }) {
  const { symbol, color } = NOTES[type]

  return (
    <Gutter symbol={symbol}>
      <Prose text={message} width={width} color={color} />
    </Gutter>
  )
}
