import { Box } from 'ink'
import type { ReactElement, ReactNode } from 'react'
import { glyph } from '../glyphs.js'

/**
 * The timeline rail.
 *
 * The glyph sits in the rail's first row and the rail continues beneath it, so a block reads as
 * one unbroken line down the left edge.
 *
 * The rail is a left-only border on a `flexGrow` box stacked under the glyph, so Yoga sizes it to
 * whatever is left of the row. Nothing counts lines, and it stays correct when content wraps or
 * the terminal resizes.
 */

export type GutterProps = {
  /** The glyph on the first row. Defaults to an unbroken rail. */
  symbol?: ReactElement
  children: ReactNode
}

export function Gutter({ symbol = glyph.bar, children }: GutterProps) {
  return (
    <Box flexDirection="row">
      <Box flexDirection="column" width={3}>
        <Box flexShrink={0} flexDirection="column">
          {symbol}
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
