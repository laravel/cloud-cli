import { Box, Text } from 'ink'
import type { ReactElement, ReactNode } from 'react'
import { SYMBOL_COLORS, SYMBOLS, type SymbolName } from '../theme.js'

/**
 * The timeline rail.
 *
 * The glyph sits in the rail's first row and the rail continues beneath it, so a block reads as
 * one unbroken line down the left edge — the same grammar as the PHP CLI, where the status symbol
 * replaces the bar's first character.
 *
 * The rail is a left-only border on a `flexGrow` box stacked under the glyph, so Yoga sizes it to
 * whatever is left of the row. Nothing counts lines, and it stays correct when content wraps or
 * the terminal resizes.
 */

export type GutterProps = {
  /**
   * A themed status glyph by name, a rendered element (the spinner passes its animated frame), or
   * `null` for an unbroken rail with no status.
   *
   * `ReactElement` rather than `ReactNode` on purpose: ReactNode includes `string`, which would
   * swallow the `SymbolName` union and make any string a valid — and silently wrong — glyph.
   */
  symbol?: SymbolName | ReactElement | null
  children: ReactNode
}

function Glyph({ symbol }: { symbol: SymbolName | ReactElement | null }) {
  if (symbol === null || symbol === undefined) {
    // No status: the rail runs unbroken through this row too.
    return <Text dimColor>{SYMBOLS.line}</Text>
  }

  if (typeof symbol === 'string') {
    return <Text color={SYMBOL_COLORS[symbol]}>{SYMBOLS[symbol]}</Text>
  }

  return symbol
}

export function Gutter({ symbol = 'dot', children }: GutterProps) {
  return (
    <Box flexDirection="row">
      <Box flexDirection="column" width={3}>
        <Box flexShrink={0} flexDirection="column">
          <Glyph symbol={symbol} />
        </Box>
        <Box
          borderStyle="single"
          borderTop={false}
          borderRight={false}
          borderBottom={false}
          borderLeftDimColor
          flexGrow={1}
        />
      </Box>
      <Box flexDirection="column" flexGrow={1}>
        {children}
      </Box>
    </Box>
  )
}
