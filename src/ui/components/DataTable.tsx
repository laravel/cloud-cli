import { Box, Text, useInput } from 'ink'
import { Fragment, useMemo, useState } from 'react'
import stringWidth from 'string-width'
import { computeColumnWidths } from '../column-widths.js'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/** Modelled on Laravel Prompts' `DataTablePrompt`: a scrolling viewport, not pages. */

export type DataTableRow = readonly string[]

export type DataTableProps = {
  title?: string | undefined
  headers: readonly string[]
  rows: readonly DataTableRow[]
  scroll?: number
  columns: number
  onSubmit?: ((index: number | null) => void) | undefined
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel?: (() => void) | undefined
}

/** The rail plus the connector column the gutter draws to the box's left. */
const GUTTER = 3

type Mode = 'browse' | 'search'

type TableState = { mode: Mode; query: string; highlighted: number; firstVisible: number }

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
 * A pty translates CR to CR+LF, and when both land in one read Ink reports `\n` with no `return`
 * flag — so `key.return` alone silently drops the keypress.
 */
const isEnter = (input: string, key: { return: boolean }): boolean =>
  key.return || input.includes('\r') || input.includes('\n')

const matches = (row: DataTableRow, query: string): boolean =>
  row.join(' ').toLowerCase().includes(query.toLowerCase())

/**
 * Graphemes, not code points: a pasted emoji must fold through the reducer as one keystroke, and
 * backspace must delete the whole cluster rather than half a surrogate pair.
 */
const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

const graphemes = (value: string): string[] =>
  [...SEGMENTER.segment(value)].map((segment) => segment.segment)

const filterRows = (rows: readonly DataTableRow[], query: string): readonly DataTableRow[] =>
  query === '' ? rows : rows.filter((row) => matches(row, query))

/** Display width, not code units, or a CJK cell overflows and shunts every column after it. */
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
  onCancel,
}: DataTableProps) {
  /**
   * One object, updated only through functional updates.
   *
   * Ink's `useInput` handler never sees later renders' values, and a held key arrives as one
   * stdin chunk — so the handler fires several times synchronously and React batches them into a
   * single render. Closures and refs are both stale for every press but the first; only an
   * updater sees pending state.
   */
  const [state, setState] = useState<TableState>({
    mode: 'browse',
    query: '',
    highlighted: 0,
    firstVisible: 0,
  })

  const { mode, query, highlighted, firstVisible } = state

  const columnCount = headers.length > 0 ? headers.length : Math.max(...rows.map((r) => r.length))

  /** Everything the frame costs, so columns fill the box instead of leaving a gap. */
  const cellSpace = columns - GUTTER - 1 - columnCount * 2 - (columnCount - 1) - 1

  // From all rows, never the filtered ones, so the table doesn't reflow while searching.
  const widths = useMemo(
    () => computeColumnWidths(headers, rows, columnCount, cellSpace),
    [headers, rows, columnCount, cellSpace],
  )

  const filtered = useMemo(() => filterRows(rows, query), [rows, query])
  const total = filtered.length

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
    if ((key.ctrl && input === 'c') || input.includes('\u0003')) {
      onCancel?.()

      return
    }

    setState((current) => {
      // One callback can carry several keystrokes; treating the chunk as one key drops the rest.
      const keystrokes = input.length > 1 && !key.ctrl && !key.meta ? graphemes(input) : [input]

      return keystrokes.reduce((state, keystroke) => reduce(state, keystroke, key), current)
    })
  })

  const visible = filtered.slice(firstVisible, firstVisible + scroll)
  const searching = mode === 'search'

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

  // The rail line lives inside the tree so clearing the table takes it away too.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={glyph.dot}>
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
