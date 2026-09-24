import { Box } from 'ink'
import { Text } from './Text.js'
import type { ReactElement, ReactNode } from 'react'
import { glyph, RAIL_COLOR } from '../glyphs.js'

/**
 * The glyph sits in the rail's first row and the rail continues beneath it, so a block reads as
 * one unbroken line. The rail is a left-only border on a `flexGrow` box, so Yoga sizes it to
 * whatever is left of the row — nothing counts lines, and it survives wrapping and resizing.
 */

export type GutterProps = {
  symbol?: ReactElement
  children: ReactNode
  isBox?: boolean
  /** No padding after the rail — for a child that paints its own left edge, like the intro. */
  flush?: boolean
}

export function Gutter({ symbol = glyph.bar, children, isBox, flush }: GutterProps) {
  return (
    <Box flexDirection="row">
      <Box flexDirection="column" width={isBox === true || flush === true ? 1 : 3}>
        <Box flexShrink={0} flexDirection="row">
          {symbol}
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
        <Box flexDirection="column" flexGrow={1}>
          {children}
        </Box>
      </Box>
    </Box>
  )
}
