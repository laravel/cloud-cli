import { Box, Text, useInput } from 'ink'
import { Fragment, useMemo, useState } from 'react'
import stringWidth from 'string-width'
import { computeColumnWidths } from '../column-widths.js'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * A scrolling, searchable table. Modelled on Laravel Prompts' `DataTablePrompt` rather than the
 * paginated table the PHP CLI hand-rolled, so it scrolls a viewport instead of turning pages and
 * has no jump-to-page.
 *
 * Two details from the original are load-bearing and easy to lose:
 *
 *  - The search line is always present, even when empty, so entering search doesn't shift the
 *    layout by a row.
 *  - The body is padded to a fixed height, so the table doesn't grow and shrink as a filter
 *    narrows the results.
 */

export type DataTableRow = readonly string[]

export type DataTableProps = {
  title?: string | undefined
  headers: readonly string[]
  rows: readonly DataTableRow[]
  /** Visible rows before scrolling. */
  scroll?: number
  columns: number
  /** Called with the highlighted row's index, or null when cancelled. */
  onSubmit?: ((index: number | null) => void) | undefined
}

/** The rail plus the connector column the gutter draws to the box's left. */
const GUTTER = 3

type Mode = 'browse' | 'search'

type TableState = { mode: Mode; query: string; highlighted: number; firstVisible: number }

/** The subset of Ink's key flags this table reads. */
type InputKey = {
  upArrow: boolean
  downArrow: boolean
  pageUp: boolean
  pageDown: boolean
  return: boolean
  escape: boolean
  backspace: boolean
  delete: boolean
  ctrl: boolean
  meta: boolean
}

/**
 * Enter, however the terminal chose to deliver it.
 *
 * A pty translates CR to CR+LF, and when both arrive in one read Ink reports the input as `\n`
 * with no `return` flag — so checking `key.return` alone silently drops the keypress.
 */
const isEnter = (input: string, key: { return: boolean }): boolean =>
  key.return || input.includes('\r') || input.includes('\n')

const matches = (row: DataTableRow, query: string): boolean =>
  row.join(' ').toLowerCase().includes(query.toLowerCase())

/**
 * Splits into user-perceived characters rather than code points or UTF-16 units.
 *
 * It matters in both directions: a pasted emoji has to fold through the reducer as one keystroke,
 * and backspace has to delete the whole cluster instead of half a surrogate pair.
 */
const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

const graphemes = (value: string): string[] =>
  [...SEGMENTER.segment(value)].map((segment) => segment.segment)

const filterRows = (rows: readonly DataTableRow[], query: string): readonly DataTableRow[] =>
  query === '' ? rows : rows.filter((row) => matches(row, query))

/**
 * Truncates and pads to an exact display width. Display width, not code units: a cell holding
 * CJK or an emoji would otherwise overflow its column and shunt every column after it.
 */
const cell = (value: string, width: number): string => {
  const flat = value.split('\n')[0] ?? ''

  if (stringWidth(flat) <= width) {
    return flat + ' '.repeat(width - stringWidth(flat))
  }

  if (width <= 1) {
    return '…'.slice(0, width)
  }

  let clipped = ''

  for (const character of flat) {
    if (stringWidth(clipped + character) > width - 1) {
      break
    }

    clipped += character
  }

  return `${clipped}…${' '.repeat(Math.max(0, width - stringWidth(clipped) - 1))}`
}

/** One row of cells, separated the way the official renderer separates them. */
function Cells({
  values,
  widths,
  inverse = false,
  dim = false,
}: {
  values: readonly string[]
  widths: readonly number[]
  inverse?: boolean
  dim?: boolean
}) {
  // The separator inverts with the row, so a highlighted row reads as one continuous band.
  const separator = inverse ? <Text inverse>│</Text> : <Text color={RAIL_COLOR}>│</Text>

  return (
    <>
      {widths.map((width, column) => (
        <Fragment key={`cell-${column}`}>
          {column > 0 ? separator : null}
          <Text inverse={inverse} dimColor={dim}>
            {` ${cell(values[column] ?? '', width)} `}
          </Text>
        </Fragment>
      ))}
    </>
  )
}

export function DataTable({
  title,
  headers,
  rows,
  scroll = 10,
  columns,
  onSubmit,
}: DataTableProps) {
  /**
   * All interaction state in one object, updated only through functional updates.
   *
   * Ink's `useInput` handler does not see later renders' values, and key repeat arrives as a
   * single stdin chunk — so Ink fires the handler several times synchronously and React batches
   * them into one render. Anything read from the closure, or from a ref refreshed during render,
   * is stale for every press but the first. Passing an updater is the only way to see pending
   * state, so the cursor, the scroll window, the mode and the query all live here together.
   */
  const [state, setState] = useState<TableState>({
    mode: 'browse',
    query: '',
    highlighted: 0,
    firstVisible: 0,
  })

  const { mode, query, highlighted, firstVisible } = state

  const columnCount = headers.length > 0 ? headers.length : Math.max(...rows.map((r) => r.length))

  /**
   * Everything the frame costs, so the columns fill the box exactly rather than leaving a gap:
   * the gutter and its connector, the box's right border, a space either side of every cell, a
   * separator between columns, and the scrollbar.
   */
  const cellSpace = columns - GUTTER - 1 - columnCount * 2 - (columnCount - 1) - 1

  // From all rows, never the filtered ones, so the table doesn't reflow while searching.
  const widths = useMemo(
    () => computeColumnWidths(headers, rows, columnCount, cellSpace),
    [headers, rows, columnCount, cellSpace],
  )

  const filtered = useMemo(() => filterRows(rows, query), [rows, query])
  const total = filtered.length

  /** One keystroke against the current state. Pure, so a chunk can be folded through it. */
  const reduce = (current: TableState, input: string, key: InputKey): TableState => {
    {
      const visibleRows = filterRows(rows, current.query)
      const count = visibleRows.length

      const moveTo = (target: number) => {
        const next = Math.max(0, Math.min(target, count - 1))

        if (next < current.firstVisible) {
          return { ...current, highlighted: next, firstVisible: next }
        }

        if (next >= current.firstVisible + scroll) {
          return { ...current, highlighted: next, firstVisible: next - scroll + 1 }
        }

        return { ...current, highlighted: next }
      }

      const atTop = { ...current, highlighted: 0, firstVisible: 0 }

      if (current.mode === 'search') {
        if (isEnter(input, key)) {
          return { ...atTop, mode: 'browse' }
        }

        if (key.escape) {
          return { ...atTop, mode: 'browse', query: '' }
        }

        if (key.backspace || key.delete) {
          return { ...atTop, query: graphemes(current.query).slice(0, -1).join('') }
        }

        if (input && !key.ctrl && !key.meta) {
          // `input` can carry several characters at once when keystrokes coalesce in the pty.
          return { ...atTop, query: current.query + input }
        }

        return current
      }

      if (key.upArrow || (key.ctrl && input === 'p')) {
        return moveTo(current.highlighted - 1)
      }

      if (key.downArrow || (key.ctrl && input === 'n')) {
        return moveTo(current.highlighted + 1)
      }

      if (key.pageUp) {
        return moveTo(current.highlighted - scroll)
      }

      if (key.pageDown) {
        return moveTo(current.highlighted + scroll)
      }

      if (key.ctrl && input === 'a') {
        return moveTo(0)
      }

      if (key.ctrl && input === 'e') {
        return moveTo(count - 1)
      }

      if (input.includes('/')) {
        return { ...atTop, mode: 'search', query: '' }
      }

      if (isEnter(input, key) && count > 0) {
        const row = visibleRows[current.highlighted]

        if (row !== undefined) {
          // Deferred: an updater must stay free of side effects.
          queueMicrotask(() => onSubmit?.(rows.indexOf(row)))
        }

        return current
      }

      if (key.escape || input.includes('q')) {
        queueMicrotask(() => onSubmit?.(null))

        return current
      }

      return current
    }
  }

  useInput((input, key) => {
    setState((current) => {
      /**
       * A terminal delivers whatever has buffered, so one callback can carry several keystrokes —
       * a held arrow key, fast typing, or a paste all arrive as a single string. Treating the
       * chunk as one key drops everything after the first character, so fold each one through.
       */
      const keystrokes = input.length > 1 && !key.ctrl && !key.meta ? graphemes(input) : [input]

      return keystrokes.reduce((state, keystroke) => reduce(state, keystroke, key), current)
    })
  })

  const visible = filtered.slice(firstVisible, firstVisible + scroll)
  const searching = mode === 'search'

  /** The scrollbar thumb's row, or -1 when everything fits. */
  const thumb = useMemo(() => {
    if (total <= scroll) {
      return -1
    }

    const maxFirst = total - scroll

    if (firstVisible === 0) {
      return 0
    }

    if (firstVisible >= maxFirst) {
      return scroll - 1
    }

    return Math.round((firstVisible / maxFirst) * (scroll - 3)) + 1
  }, [total, scroll, firstVisible])

  // The separating rail line lives inside the tree rather than being written before mounting, so
  // clearing the table takes it away too and whatever follows supplies its own.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={glyph.dot} hasTitle={typeof title !== 'undefined'}>
        <TitledBox
          fullBleedX={true}
          title={title}
          footer={
            total > scroll
              ? `Viewing ${firstVisible + 1}-${Math.min(firstVisible + scroll, total)} of ${total}${query === '' ? '' : ' results'}`
              : undefined
          }
          width={columns - GUTTER}
        >
          {/* Always rendered, so entering search costs no vertical shift. */}
          <Box flexDirection="row">
            <Box flexGrow={1}>
              <Text>
                {searching ? <Text color="cyan">/</Text> : <Text dimColor>/</Text>}{' '}
                {query === '' ? (
                  <Text dimColor>{searching ? '█' : 'Search'}</Text>
                ) : (
                  <Text>
                    {query}
                    {searching ? '█' : ''}
                  </Text>
                )}
              </Text>
            </Box>
            <Text color={RAIL_COLOR}>│</Text>
          </Box>

          <Box>
            {widths.map((width, i) => (
              <Text key={i} color={RAIL_COLOR}>
                {'─'.repeat(width + 2)}
                {i === widths.length - 1 ? '─' : '┬'}
              </Text>
            ))}
            <Text color={RAIL_COLOR}>┤</Text>
          </Box>

          <Box flexDirection="row">
            <Cells values={headers} widths={widths} dim />
            <Text color={RAIL_COLOR}> │</Text>
          </Box>

          <Box height={1}>
            {widths.map((width, i) => (
              <Text key={i} color={RAIL_COLOR}>
                {'─'.repeat(width + 2)}
                {i === widths.length - 1 ? '─' : '┼'}
              </Text>
            ))}
            <Text color={RAIL_COLOR}>┤</Text>
          </Box>
          {total === 0 ? (
            <Text dimColor>{query === '' ? 'No rows.' : 'No results found.'}</Text>
          ) : (
            Array.from({ length: scroll }, (_, row) => {
              const item = visible[row]
              const isHighlighted = !searching && firstVisible + row === highlighted

              return (
                <Box key={`row-${firstVisible + row}`}>
                  <Cells
                    values={item ?? []}
                    widths={widths}
                    inverse={isHighlighted}
                    dim={searching}
                  />
                  {/* Any slack between the columns and the box edge collects here, so the
                    scrollbar stays flush right whatever the column budget works out to. */}
                  <Box flexGrow={1} />
                  {thumb >= 0 ? (
                    <Text color={row === thumb ? 'cyan' : RAIL_COLOR}>
                      {row === thumb ? '┃' : '│'}
                    </Text>
                  ) : null}
                </Box>
              )
            })
          )}
          <Box height={1}>
            {widths.map((width, i) => (
              <Text key={i} color={RAIL_COLOR}>
                {'─'.repeat(width + 2)}
                {i === widths.length - 1 ? '─' : '┴'}
              </Text>
            ))}
            <Text color={RAIL_COLOR}>┤</Text>
          </Box>
        </TitledBox>
      </Gutter>
    </Box>
  )
}
