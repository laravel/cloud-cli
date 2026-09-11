import { Text } from 'ink'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'

/** A one-line status block: a glyph in the rail, the message beside it. */

export type NoteType = 'intro' | 'success' | 'info' | 'warning' | 'error'

const NOTES = {
  intro: { symbol: glyph.dot, color: 'cyan' },
  // `info` pairs the dot with green rather than the dot's own cyan.
  info: { symbol: glyph.dot, color: 'green' },
  success: { symbol: glyph.success, color: 'green' },
  warning: { symbol: glyph.warning, color: 'yellow' },
  error: { symbol: glyph.failure, color: 'red' },
} as const

export function Note({ message, type }: { message: string; type: NoteType }) {
  const { symbol, color } = NOTES[type]

  return (
    <Gutter symbol={symbol}>
      <Text color={color} wrap="wrap">
        {message}
      </Text>
    </Gutter>
  )
}
