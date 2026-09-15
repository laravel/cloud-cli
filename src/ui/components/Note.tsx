import { Text } from 'ink'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'

/**
 * A one-line status block: a glyph in the rail, the message beside it.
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

export function Note({ message, type }: { message: string; type: NoteType }) {
  const { symbol, color } = NOTES[type]

  return (
    <Gutter symbol={symbol}>
      <Text {...(color === undefined ? {} : { color })} wrap="wrap">
        {message}
      </Text>
    </Gutter>
  )
}
