import { Box, Text } from 'ink'
import type { ReactElement, ReactNode } from 'react'
import { glyph, RAIL_COLOR } from '../glyphs.js'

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
  hasTitle?: boolean
  isBox?: boolean
}

export function Gutter({ symbol = glyph.bar, children, isBox }: GutterProps) {
  return (
    <Box flexDirection="row">
      <Box flexDirection="column" width={isBox ? 1 : 3}>
        <Box flexShrink={0} flexDirection="row">
          {symbol}
          {/* {!isBox || hasTitle ? null : <Text color={RAIL_COLOR}>──</Text>} */}
        </Box>
        <Box
          borderStyle="single"
          borderTop={false}
          borderRight={false}
          borderBottom={false}
          borderLeftColor={RAIL_COLOR}
          flexGrow={1}
        />
        {isBox ? <Text color={RAIL_COLOR}>├</Text> : null}
      </Box>
      <Box flexDirection="row" flexGrow={1}>
        {isBox ? (
          <Box flexDirection="column" width={2}>
            <Box flexGrow={1} />
            <Text color={RAIL_COLOR}>──</Text>
          </Box>
        ) : null}
        {children}
      </Box>
    </Box>
  )
}
