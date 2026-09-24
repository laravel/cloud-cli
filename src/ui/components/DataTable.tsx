import { Box, useInput } from 'ink'
import { Text } from './Text.js'
import { Fragment, useEffect, useMemo, useState } from 'react'
import stringWidth from 'string-width'
import { computeColumnWidths } from '../column-widths.js'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import { ctrl, graphemes, isCancel, isEnter, keystrokes, type ModifierKey } from '../keys.js'
import { clampIndex, thumbRow, windowFor } from '../scroll.js'
import { cell } from '../cell.js'
import { Gutter } from './Gutter.js'
import { Rule, TitledBox } from './TitledBox.js'

/** A scrolling viewport, not pages: no `Page 1 of 1`, no keybinding footer. */

export type DataTableRow = readonly string[]

/** A key that does something to the highlighted row. Enter is always there and always selects. */
export type DataTableAction = { key: string; label: string }

/**
 * Which row, and what was asked of it. `select` is Enter.
 *
 * `index` is the row's position among `rows` and whatever the feed appended, or -1 for a row only
 * a search turned up. A caller with a feed should find the row by its id rather than its place.
 */
export type DataTableChoice = { index: number; row: DataTableRow; action: string }

/**
 * Where more rows come from, for a table over a list the API pages.
 *
 * The component owns the viewport and decides when it needs more; the caller owns the fetching.
 * That is the split `DeployMonitor` settled, and it is what keeps this testable with no API.
 */
export type DataTableFeed = {
  /** Every row there is to reach, when known — what the footer counts and the thumb spans. */
  total: number | null
  /** `rows` was already everything. */
  done: boolean
  /** The next page's rows, to append. `capped` when it stopped at a limit with more behind it. */
  more: () => Promise<{ rows: readonly DataTableRow[]; done: boolean; capped?: boolean }>
  /**
   * Search on the server. Without it, searching loads whatever is left and filters that — correct,
   * and slow only for a list nobody could search on the server anyway.
   */
  search?: ((query: string) => Promise<readonly DataTableRow[]>) | undefined
}

export type DataTableProps = {
  title?: string | undefined
  headers: readonly string[]
  rows: readonly DataTableRow[]
  feed?: DataTableFeed | undefined
  scroll?: number
  columns: number
  /**
   * Extra keys, shown in a hint line under the table. Nothing else in the design carries one —
   * a shortcut nobody can see is not a feature, and these are the only ones that exist.
   */
  actions?: readonly DataTableAction[] | undefined
  onSubmit?: ((choice: DataTableChoice | null) => void) | undefined
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel?: (() => void) | undefined
}

export const SELECT = 'select'

/** The rail plus the connector column the gutter draws to the box's left. */
const GUTTER = 3

/** `/ Search` plus somewhere to type, so the box never narrows behind its own search line. */
const SEARCH_FLOOR = 24

/** The scrollbar column and the padding that keeps it clear of the right border. */
const SCROLLBAR = 2

type Mode = 'browse' | 'search'

/** How long typing has to pause before a search goes to the server. */
const SEARCH_DELAY = 250

type TableState = {
  mode: Mode
  query: string
  highlighted: number
  firstVisible: number
  loaded: readonly DataTableRow[]
  done: boolean
  loading: boolean
  failed: boolean
  /** Stopped at a limit, so a search covers only what loaded. */
  capped: boolean
  /** The query a server search is out for. */
  looking: string | null
  /** What the server answered, and for which query — an answer to an older one is ignored. */
  found: { query: string; rows: readonly DataTableRow[] } | null
}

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

/**
 * What is on offer. A search is the loaded rows that match plus whatever the server found beyond
 * them, filtered the same way: the server only matches on name, and a region typed into the box
 * should not lose the loaded rows it matched.
 */
function shownRows(state: TableState): readonly DataTableRow[] {
  const found = state.found?.query === state.query ? state.found.rows : []
  const loaded = new Set(state.loaded.map((row) => row[0]))
  const extra = found.filter((row) => !loaded.has(row[0]))

  return filterRows([...state.loaded, ...extra], state.query)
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
            {` ${cell((values[column] ?? '').split('\n')[0] ?? '', width)} `}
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
  feed,
  scroll = 10,
  columns,
  actions = [],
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
    loaded: rows,
    done: feed?.done ?? true,
    loading: false,
    failed: false,
    capped: false,
    looking: null,
    found: null,
  })

  const { mode, query, highlighted, firstVisible, loaded, done, loading, failed, capped, looking } =
    state

  // Within a screen of the end, the next page. Searching without a server search needs all of it.
  const wantsMore =
    query === '' && mode === 'browse'
      ? highlighted >= loaded.length - scroll
      : feed?.search === undefined

  useEffect(() => {
    if (feed === undefined || done || loading || failed || !wantsMore) {
      return
    }

    setState((current) => ({ ...current, loading: true }))

    feed.more().then(
      (page) =>
        setState((current) => ({
          ...current,
          loaded: [...current.loaded, ...page.rows],
          done: page.done,
          capped: page.capped === true,
          loading: false,
        })),
      // Not fatal: what is loaded can still be picked from, and the footer says why it stopped.
      () => setState((current) => ({ ...current, loading: false, failed: true })),
    )
  }, [feed, done, loading, failed, wantsMore])

  useEffect(() => {
    const search = feed?.search

    // Once everything is loaded the rows already hold every answer the server could give.
    if (search === undefined || query === '' || done) {
      return
    }

    const timer = setTimeout(() => {
      setState((current) => ({ ...current, looking: query }))

      const settle = (rows: readonly DataTableRow[] | null) =>
        setState((current) => ({
          ...current,
          looking: current.looking === query ? null : current.looking,
          found: rows === null ? current.found : { query, rows },
        }))

      search(query).then(settle, () => settle(null))
    }, SEARCH_DELAY)

    return () => clearTimeout(timer)
  }, [feed, query, done])

  const columnCount = headers.length > 0 ? headers.length : Math.max(...rows.map((r) => r.length))

  /** Everything but the cells: borders, padding, dividers and the scrollbar. */
  const frame = 1 + columnCount * 2 + (columnCount - 1) + 1 + SCROLLBAR
  const available = columns - GUTTER

  // From all rows, never the filtered ones, so the table doesn't reflow while searching.
  const widths = useMemo(
    () => computeColumnWidths(headers, rows, columnCount, available - frame),
    [headers, rows, columnCount, available, frame],
  )

  /**
   * Sized to its content, like the static table, and only clamped by the terminal.
   *
   * The floors are what stop it collapsing behind its own chrome: the title and the footer live in
   * the borders, and the search line sits inside. A narrow table whose title runs past the corner
   * looks broken in a way a slightly-too-wide one does not.
   */
  const width = useMemo(() => {
    const content = widths.reduce((total, columnWidth) => total + columnWidth, 0) + frame

    // The widest footer these rows could ever produce, not the one showing: the text gains
    // " results" while you filter, and sizing to it would reflow the box as you type.
    const most = Math.max(rows.length, feed?.total ?? 0)

    const footerFloor =
      most > scroll ? stringWidth(`Viewing 1-${scroll} of ${most} results · Searching...`) + 4 : 0

    const floors = [content, stringWidth(title ?? '') + 4, footerFloor, SEARCH_FLOOR]

    return Math.min(available, Math.max(...floors))
  }, [widths, frame, available, title, rows.length, feed?.total, scroll])

  const filtered = useMemo(() => shownRows(state), [state])
  const total = filtered.length

  /** What the footer counts and the thumb spans: the whole list, not the part loaded. */
  const reachable = query === '' ? Math.max(total, feed?.total ?? 0) : total

  const reduce = (current: TableState, input: string, key: InputKey): TableState => {
    {
      const visibleRows = shownRows(current)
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

      const chosen = isEnter(input, key)
        ? SELECT
        : actions.find((action) => input.includes(action.key))?.key

      if (chosen !== undefined && count > 0) {
        const row = visibleRows[current.highlighted]

        if (row !== undefined) {
          // Deferred: an updater must stay free of side effects.
          queueMicrotask(() =>
            onSubmit?.({ index: current.loaded.indexOf(row), row, action: chosen }),
          )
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

  const thumb = thumbRow(reachable, scroll, firstVisible)

  const activity = failed
    ? 'Could not load more'
    : capped && query !== '' && feed?.search === undefined
      ? `Searched the first ${loaded.length.toLocaleString('en-US')}`
      : looking !== null
        ? 'Searching...'
        : loading
          ? 'Loading...'
          : null

  const position =
    reachable > scroll
      ? `Viewing ${firstVisible + 1}-${Math.min(firstVisible + scroll, total)} of ${reachable}${query === '' ? '' : ' results'}`
      : null

  const footer = [position, activity].filter((part) => part !== null).join(' · ')

  // The rail line lives inside the tree so clearing the table takes it away too.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={glyph.pending}>
        <TitledBox
          fullBleedX={true}
          title={title}
          footer={footer === '' ? undefined : footer}
          width={width}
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
            <Rule color={RAIL_COLOR} />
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
            <Rule color={RAIL_COLOR} />
            <Text color={RAIL_COLOR}>┤</Text>
          </Box>
          {total === 0 ? (
            <Text dimColor>
              {activity !== null && !failed
                ? activity
                : query === ''
                  ? 'No rows.'
                  : 'No results found.'}
            </Text>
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
                  {/* The scrollbar is its own line, inset one column from the right border, never
                      the border itself — which is what this did first and was wrong. Thumb `┃` in
                      cyan on a `│` rail, then a space, then the border; that space is the box's
                      padding. The box's bottom border
                      is the only line under the content: a second rule closing the columns read as
                      a double border. */}
                  <Text> </Text>
                  <Text color={RAIL_COLOR}>│</Text>
                </Box>
              )
            })
          )}
          {actions.length === 0 ? null : (
            <Box flexDirection="row">
              <Box flexGrow={1}>
                <Text dimColor>
                  {actions.map((action) => `${action.key} ${action.label}`).join('  ·  ')}
                </Text>
              </Box>
              <Text color={RAIL_COLOR}>│</Text>
            </Box>
          )}
        </TitledBox>
      </Gutter>
    </Box>
  )
}
