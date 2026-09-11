import { Box, Text } from 'ink'
import type { ReactNode } from 'react'

/**
 * A rounded box whose top border carries a title and whose bottom border carries a right-aligned
 * footer — the shape Ink's own `<Box>` can't produce, since a border is drawn as a unit and
 * nothing can be painted over it.
 *
 * The borders are composed rather than drawn: the top and bottom are flex rows of
 * `edge | label | rule | edge`, and the body is a Box with only its left and right borders, so
 * Yoga still sizes and wraps the content.
 *
 * The rule between the corners is a long run of `─` inside a `flexGrow` box clipped to one row.
 * That fills the free space exactly, without measuring. `ink-titled-box` instead measures with
 * `measureElement` in a `useEffect` and re-renders, which cannot work here: under
 * `renderToString` the effect runs but its state update never reaches the output, so every
 * one-shot command would render a zero-width border.
 */

/** Long enough to span any terminal; it is clipped, never printed in full. */
const RULE = '─'.repeat(400)

type Corners = { topLeft: string; topRight: string; bottomLeft: string; bottomRight: string }

const ROUND: Corners = { topLeft: '╭', topRight: '╮', bottomLeft: '╰', bottomRight: '╯' }
const SQUARE: Corners = { topLeft: '┌', topRight: '┐', bottomLeft: '└', bottomRight: '┘' }

export type TitledBoxProps = {
  /** Sits in the top border, just after the corner. */
  title?: string | undefined
  /** Sits in the bottom border, right-aligned against the closing corner. */
  footer?: string | undefined
  /** Total width including borders. Content wraps rather than widening the box. */
  width?: number | undefined
  borderStyle?: 'round' | 'square' | undefined
  /**
   * The border, corners, rule and footer. Bright black, matching Laravel Prompts' `DrawsBoxes`,
   * which wraps all of them in one colour span. The title is deliberately excluded — Prompts
   * renders it dim instead, so it reads as a label rather than as more border.
   */
  color?: string | undefined
  children: ReactNode
  fullBleedX?: boolean
}

function Edge({ children, color }: { children: string; color: string }) {
  return (
    <Box flexShrink={0}>
      <Text color={color}>{children}</Text>
    </Box>
  )
}

/**
 * Fills the space between the corners. Clipped by height so no ellipsis is added.
 *
 * `flexBasis={0}` is load-bearing: without it the 400-character rule counts towards the row's
 * natural width, so a box with no explicit `width` grows to 400 columns, wraps, and becomes
 * taller than the terminal — at which point Ink can no longer erase its own frame and every
 * render appends a fresh copy instead of replacing the last.
 */
function Rule({ color }: { color: string }) {
  return (
    <Box flexGrow={1} flexBasis={0} overflow="hidden" height={1}>
      <Text color={color}>{RULE}</Text>
    </Box>
  )
}

export function TitledBox({
  title,
  footer,
  width,
  borderStyle = 'round',
  color = 'gray',
  children,
  fullBleedX = false,
}: TitledBoxProps) {
  const corners = borderStyle === 'round' ? ROUND : SQUARE
  const hasTitle = title !== undefined && title !== ''
  const hasFooter = footer !== undefined && footer !== ''

  return (
    <Box flexDirection="column" alignSelf="flex-start" {...(width === undefined ? {} : { width })}>
      <Box>
        {hasTitle ? (
          <Box flexShrink={0}>
            <Text dimColor>{title}</Text>
          </Box>
        ) : null}
        {hasTitle ? <Edge color={color}> </Edge> : null}
        <Rule color={color} />
        <Edge color={color}>{corners.topRight}</Edge>
      </Box>

      <Box
        borderStyle={borderStyle === 'round' ? 'round' : 'single'}
        borderTop={false}
        borderBottom={false}
        borderLeft={false}
        borderRight={!fullBleedX}
        borderColor={color}
        flexDirection="column"
      >
        {children}
      </Box>

      <Box>
        <Rule color={color} />
        {hasFooter ? <Edge color={color}> </Edge> : null}
        {hasFooter ? (
          <Box flexShrink={0}>
            <Text color={color}>{footer}</Text>
          </Box>
        ) : null}
        <Edge color={color}>{hasFooter ? ` ${corners.bottomRight}` : corners.bottomRight}</Edge>
      </Box>
    </Box>
  )
}
