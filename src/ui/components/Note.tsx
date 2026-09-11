import { Text } from 'ink'
import type { SymbolName } from '../theme.js'
import { SYMBOL_COLORS } from '../theme.js'
import { Gutter } from './Gutter.js'

/**
 * A one-line status block. `info` deliberately pairs the dot glyph with green text, as the PHP's
 * `NoteRenderer` does.
 */

export type NoteType = 'intro' | 'outro' | 'success' | 'info' | 'warning' | 'error'

const NOTE_SYMBOLS: Record<NoteType, SymbolName> = {
  intro: 'dot',
  outro: 'dot',
  success: 'success',
  info: 'dot',
  warning: 'warning',
  error: 'failure',
}

/** The text colour, which is not always the glyph's. */
const NOTE_COLORS: Record<NoteType, string> = {
  intro: 'cyan',
  outro: 'cyan',
  success: 'green',
  info: 'green',
  warning: 'yellow',
  error: 'red',
}

export function Note({ message, type }: { message: string; type: NoteType }) {
  const symbol = NOTE_SYMBOLS[type]

  return (
    <Gutter symbol={symbol}>
      <Text color={NOTE_COLORS[type] ?? SYMBOL_COLORS[symbol]} wrap="wrap">
        {message}
      </Text>
    </Gutter>
  )
}
