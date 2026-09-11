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
  /** Renders the border, title and footer dim. */
  dim?: boolean | undefined
  color?: string | undefined
  children: ReactNode
}

function Edge({
  children,
  dim,
  color,
}: {
  children: string
  dim: boolean
  color?: string | undefined
}) {
  return (
    <Box flexShrink={0}>
      <Text dimColor={dim} {...(color === undefined ? {} : { color })}>
        {children}
      </Text>
    </Box>
  )
}

/** Fills the space between the corners. Clipped by height so no ellipsis is added. */
function Rule({ dim, color }: { dim: boolean; color?: string | undefined }) {
  return (
    <Box flexGrow={1} overflow="hidden" height={1}>
      <Text dimColor={dim} {...(color === undefined ? {} : { color })}>
        {RULE}
      </Text>
    </Box>
  )
}

export function TitledBox({
  title,
  footer,
  width,
  borderStyle = 'round',
  dim = true,
  color,
  children,
}: TitledBoxProps) {
  const corners = borderStyle === 'round' ? ROUND : SQUARE
  const hasTitle = title !== undefined && title !== ''
  const hasFooter = footer !== undefined && footer !== ''

  return (
    <Box flexDirection="column" alignSelf="flex-start" {...(width === undefined ? {} : { width })}>
      <Box>
        <Edge dim={dim} color={color}>
          {hasTitle ? `${corners.topLeft} ` : corners.topLeft}
        </Edge>
        {hasTitle ? (
          <Box flexShrink={0}>
            <Text {...(color === undefined ? {} : { color })}>{title}</Text>
          </Box>
        ) : null}
        {hasTitle ? (
          <Edge dim={dim} color={color}>
            {' '}
          </Edge>
        ) : null}
        <Rule dim={dim} color={color} />
        <Edge dim={dim} color={color}>
          {corners.topRight}
        </Edge>
      </Box>

      <Box
        borderStyle={borderStyle === 'round' ? 'round' : 'single'}
        borderTop={false}
        borderBottom={false}
        borderDimColor={dim}
        {...(color === undefined ? {} : { borderColor: color })}
        paddingX={1}
        flexDirection="column"
      >
        {children}
      </Box>

      <Box>
        <Edge dim={dim} color={color}>
          {corners.bottomLeft}
        </Edge>
        <Rule dim={dim} color={color} />
        {hasFooter ? (
          <Edge dim={dim} color={color}>
            {' '}
          </Edge>
        ) : null}
        {hasFooter ? (
          <Box flexShrink={0}>
            <Text dimColor={dim} {...(color === undefined ? {} : { color })}>
              {footer}
            </Text>
          </Box>
        ) : null}
        <Edge dim={dim} color={color}>
          {hasFooter ? ` ${corners.bottomRight}` : corners.bottomRight}
        </Edge>
      </Box>
    </Box>
  )
}
