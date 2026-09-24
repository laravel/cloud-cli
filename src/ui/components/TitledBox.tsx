import { Box } from 'ink'
import { Text } from './Text.js'
import type { ReactNode } from 'react'
import { CodeSpans } from './Code.js'

/**
 * A box whose borders carry a title and footer — a shape Ink's `<Box>` can't produce, since a
 * border is drawn as a unit and nothing can be painted over it. The borders are composed from
 * flex rows instead, so Yoga still sizes and wraps the content.
 *
 * `ink-titled-box` measures with `measureElement` in a `useEffect` and re-renders, which cannot
 * work here: under `renderToString` the effect runs but its state update never reaches the
 * output, so every one-shot command would render a zero-width border.
 */

const RULE = '─'.repeat(400)

/**
 * The columns a box of this width has for its content: everything but the right border.
 *
 * Exported so a caller that has to wrap text itself measures the same thing the box does. Working
 * it out again at the call site is how the table came to shave a column off its own separator
 * twice.
 */
export const contentWidth = (width: number): number => width - 1

/**
 * **Always pass an explicit `width`.** Without one the rule blows past the terminal — see
 * `flexBasis` below. A boxed child of `Gutter` passes `isBox`, which drops this box's own left
 * border and uses the rail as its left edge, joined at the bottom by `├`: one line, not two
 * parallel ones.
 */
type Corners = { topLeft: string; topRight: string; bottomLeft: string; bottomRight: string }

const ROUND: Corners = { topLeft: '╭', topRight: '╮', bottomLeft: '╰', bottomRight: '╯' }
const SQUARE: Corners = { topLeft: '┌', topRight: '┐', bottomLeft: '└', bottomRight: '┘' }

export type TitledBoxProps = {
  title?: string | undefined
  footer?: string | undefined
  width?: number | undefined
  borderStyle?: 'round' | 'square' | undefined
  /** The title is excluded on purpose: it renders dim, so it reads as a label not more border. */
  color?: string | undefined
  /**
   * Colors the title only. State belongs here rather than on `color`, because the frame's left
   * edge is the shared timeline rail — recoloring part of a continuous line reads as a glitch.
   */
  titleColor?: string | undefined
  children: ReactNode
  fullBleedX?: boolean
  /**
   * Draw its own left edge and a column of padding either side, for a box that stands alone
   * rather than hanging off the rail — `watchtower`, which is not a timeline. Everything else
   * about it stays: the corners, the dim title in the top border, the footer in the bottom one.
   */
  closed?: boolean
}

/** The columns a `closed` box of this width has for its content: both edges and both pads off. */
export const closedContentWidth = (width: number): number => width - 4

function Edge({ children, color }: { children: string; color: string }) {
  return (
    <Box flexShrink={0}>
      <Text color={color}>{children}</Text>
    </Box>
  )
}

/**
 * Clipped by height so no ellipsis is added.
 *
 * `flexBasis={0}` is load-bearing: without it the rule's 400 characters count towards the row's
 * natural width, so a box with no explicit `width` grows past the terminal — and once a frame is
 * taller than the terminal Ink can no longer erase it, so every render appends a fresh copy.
 */
export function Rule({ color }: { color: string }) {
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
  titleColor,
  children,
  fullBleedX = false,
  closed = false,
}: TitledBoxProps) {
  const corners = borderStyle === 'round' ? ROUND : SQUARE
  const hasTitle = title !== undefined && title !== ''
  const hasFooter = footer !== undefined && footer !== ''

  return (
    <Box flexDirection="column" alignSelf="flex-start" {...(width === undefined ? {} : { width })}>
      <Box>
        {closed ? (
          <Edge color={color}>{hasTitle ? `${corners.topLeft}─ ` : corners.topLeft}</Edge>
        ) : null}
        {hasTitle ? (
          <Box flexShrink={0}>
            <Text>
              <CodeSpans
                text={title}
                dim={titleColor === undefined}
                {...(titleColor === undefined ? {} : { color: titleColor })}
              />
            </Text>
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
        borderLeft={closed}
        borderRight={!fullBleedX}
        borderColor={color}
        flexDirection="column"
        {...(closed ? { paddingX: 1 } : {})}
      >
        {children}
      </Box>

      <Box>
        {closed ? <Edge color={color}>{corners.bottomLeft}</Edge> : null}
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
