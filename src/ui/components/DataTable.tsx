import { Box, Text, useInput } from 'ink'
import { Fragment, useMemo, useState } from 'react'
import stringWidth from 'string-width'
import { computeColumnWidths } from '../column-widths.js'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import { ctrl, graphemes, isCancel, isEnter, keystrokes, type ModifierKey } from '../keys.js'
import { clampIndex, thumbRow, windowFor } from '../scroll.js'
import { truncate } from '../truncate.js'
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

/** The scrollbar column and the padding that keeps it clear of the right border. */
const SCROLLBAR = 2

type Mode = 'browse' | 'search'

type TableState = { mode: Mode; query: string; highlighted: number; firstVisible: number }

type InputKey = ModifierKey & {
  upArrow: boolean
  downArrow: boolean
  pageUp: boolean
  pageDown: boolean
  return: boolean
  escape: boolean
  backspace: boolean
  delete: boolean
}

const matches = (row: DataTableRow, query: string): boolean =>
  row.join(' ').toLowerCase().includes(query.toLowerCase())

const filterRows = (rows: readonly DataTableRow[], query: string): readonly DataTableRow[] =>
  query === '' ? rows : rows.filter((row) => matches(row, query))

const cell = (value: string, width: number): string => {
  const clipped = truncate(value.split('\n')[0] ?? '', width)

  return clipped + ' '.repeat(Math.max(0, width - stringWidth(clipped)))
}

/**
 * Takes up whatever the columns left over, so a rule still reaches the right border when the
 * natural column widths come in under budget. `flexBasis={0}` for the reason it is in
 * `TitledBox` — otherwise the 400 characters count towards the row's natural width.
 */
function RuleFill() {
  return (
    <Box flexGrow={1} flexBasis={0} overflow="hidden" height={1}>
      <Text color={RAIL_COLOR}>{'─'.repeat(400)}</Text>
    </Box>
  )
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
  const cellSpace = columns - GUTTER - 1 - columnCount * 2 - (columnCount - 1) - 1 - SCROLLBAR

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

      const moveTo = (target: number): TableState => ({
        ...current,
        ...windowFor(clampIndex(target, count), current.firstVisible, scroll),
      })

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

      if (key.upArrow || ctrl(input, key, 'p')) {
        return moveTo(current.highlighted - 1)
      }

      if (key.downArrow || ctrl(input, key, 'n')) {
        return moveTo(current.highlighted + 1)
      }

      if (key.pageUp) {
        return moveTo(current.highlighted - scroll)
      }

      if (key.pageDown) {
        return moveTo(current.highlighted + scroll)
      }

      if (ctrl(input, key, 'a')) {
        return moveTo(0)
      }

      if (ctrl(input, key, 'e')) {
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
    if (isCancel(input, key)) {
      onCancel?.()

      return
    }

    setState((current) =>
      keystrokes(input, key).reduce((next, keystroke) => reduce(next, keystroke, key), current),
    )
  })

  const visible = filtered.slice(firstVisible, firstVisible + scroll)
  const searching = mode === 'search'

  const thumb = thumbRow(total, scroll, firstVisible)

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
            <RuleFill />
            <Text color={RAIL_COLOR}>┤</Text>
          </Box>

          <Box flexDirection="row">
            <Cells values={headers} widths={widths} dim />
            <Box flexGrow={1} />
            <Text color={RAIL_COLOR}>│</Text>
          </Box>

          <Box height={1}>
            {widths.map((width, i) => (
              <Text key={i} color={RAIL_COLOR}>
                {'─'.repeat(width + 2)}
                {i === widths.length - 1 ? '─' : '┼'}
              </Text>
            ))}
            <RuleFill />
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
                  {/* The scrollbar is its own line, inset from the border rather than part of it. */}
                  <Text> </Text>
                  <Text color={RAIL_COLOR}>│</Text>
                </Box>
              )
            })
          )}
        </TitledBox>
      </Gutter>
    </Box>
  )
}
