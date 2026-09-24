import { Box } from 'ink'
import { Text } from './components/Text.js'
import type { ReactNode } from 'react'
import { Rule } from './components/TitledBox.js'
import { RAIL_COLOR } from './glyphs.js'
import { ctrl, type ModifierKey } from './keys.js'
import { clampIndex, type Window, windowFor, wrapIndex } from './scroll.js'

/** What `Select` and `MultiSelect` share: a scrolling list of options and how to move through it. */

export type Option = { value: string; label: string }

/**
 * The box's footer. A function is passed whatever is currently highlighted or ticked, so a
 * prompt can count, price or describe the selection as it changes.
 */
export type Info<T> = string | undefined | ((current: T) => string | undefined)

export const infoText = <T,>(info: Info<T>, current: T): string | undefined =>
  typeof info === 'function' ? info(current) : info

/**
 * Filtering a list the prompt already holds. Options fetched per keystroke are a different thing
 * and would make this component sometimes async.
 */
export const filterOptions = (options: readonly Option[], query: string): readonly Option[] =>
  query === ''
    ? options
    : options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()))

/**
 * Always drawn when a prompt is searchable, so entering search costs no vertical shift. The rule
 * below it is part of the row — the query is chrome, not one of the things being chosen.
 */
export function SearchRow({ query, active }: { query: string; active: boolean }) {
  return (
    <>
      <Box>
        {active ? <Text color="cyan">{'/ '}</Text> : <Text dimColor>{'/ '}</Text>}
        {query === '' ? (
          <Text dimColor>{active ? '█' : 'Search'}</Text>
        ) : (
          <Text>
            {query}
            {active ? '█' : ''}
          </Text>
        )}
      </Box>
      <Box height={1}>
        <Rule color={RAIL_COLOR} />
      </Box>
    </>
  )
}

/** `› ◻ ` before the label, then the box's padding and right border after it. */
const CHROME = 6

export const optionLabelWidth = (width: number, scrollable: boolean): number =>
  width - CHROME - (scrollable ? 1 : 0)

export type NavigationKey = ModifierKey & {
  upArrow: boolean
  downArrow: boolean
  leftArrow: boolean
  rightArrow: boolean
  pageUp: boolean
  pageDown: boolean
  tab: boolean
  shift: boolean
}

/**
 * Moving the highlight, which both prompts do identically. Returns null when the keystroke is not
 * navigation, leaving the caller to handle its own keys.
 *
 * Stepping wraps — pressing up on the first option lands on the last — while paging clamps.
 */
export function navigate(
  current: Window,
  input: string,
  key: NavigationKey,
  count: number,
  scroll: number,
): Window | null {
  const step = (delta: number): Window =>
    windowFor(wrapIndex(current.highlighted + delta, count), current.firstVisible, scroll)

  const page = (delta: number): Window =>
    windowFor(clampIndex(current.highlighted + delta, count), current.firstVisible, scroll)

  if (
    key.upArrow ||
    key.leftArrow ||
    (key.tab && key.shift) ||
    ctrl(input, key, 'p') ||
    ctrl(input, key, 'b') ||
    input === 'k' ||
    input === 'h'
  ) {
    return step(-1)
  }

  if (
    key.downArrow ||
    key.rightArrow ||
    key.tab ||
    ctrl(input, key, 'n') ||
    ctrl(input, key, 'f') ||
    input === 'j' ||
    input === 'l'
  ) {
    return step(1)
  }

  if (key.pageUp) {
    return page(-scroll)
  }

  if (key.pageDown) {
    return page(scroll)
  }

  return null
}

/**
 * One option. The scrollbar is its own line, inset from the border by the box's padding — never
 * the border itself.
 */
export function OptionRow({
  children,
  row,
  thumb,
}: {
  children: ReactNode
  row: number
  thumb: number
}) {
  return (
    <Box>
      {children}
      <Box flexGrow={1} />
      {thumb >= 0 ? (
        <Text color={row === thumb ? 'cyan' : RAIL_COLOR}>{row === thumb ? '┃' : '│'}</Text>
      ) : null}
      <Text> </Text>
    </Box>
  )
}
