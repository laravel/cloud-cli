import { Box, Text } from 'ink'
import { Fragment } from 'react'
import { cell } from '../cell.js'
import { computeColumnWidths } from '../column-widths.js'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import { Gutter } from './Gutter.js'
import { Rule, TitledBox } from './TitledBox.js'

/**
 * The static sibling of `DataTable`: no viewport, no keys, just the rows. Prompts renders this
 * through Symfony's table helper and then re-splits the string it produces; here Yoga does the
 * layout, so what is left is the column budget.
 *
 * The box is sized to its content and only clamped by the terminal. `DataTable` fills the width
 * on purpose — it has a scrollbar and a footer to hang off the right edge — but a static table
 * has nothing there, and stretching four short columns across 200 columns reads as a rule with
 * words at one end.
 *
 * A cell may hold several lines. With `subtext`, everything after the first renders dim — that is
 * how `usage` hangs a description under a value. Off by default: `cache:types` stacks a list of
 * regions in one cell, and every region there carries the same weight.
 */

export type TableRow = readonly string[]

export type TableProps = {
  headers?: readonly string[] | undefined
  rows: readonly TableRow[]
  columns: number
  /** Dim every line of a cell after the first. */
  subtext?: boolean | undefined
}

/** The rail plus the connector column the gutter draws to the box's left. */
const GUTTER = 3

/** Each column costs a space either side, and every column but the first a separator. */
const perColumn = 3

function Row({
  values,
  widths,
  dim = false,
}: {
  values: readonly string[]
  widths: readonly number[]
  dim?: boolean
}) {
  return (
    <>
      {widths.map((width, column) => (
        <Fragment key={`cell-${column}`}>
          {column > 0 ? <Text color={RAIL_COLOR}>│</Text> : null}
          <Text dimColor={dim}>{` ${cell(values[column] ?? '', width)} `}</Text>
        </Fragment>
      ))}
    </>
  )
}

export function Table({ headers = [], rows, columns, subtext = false }: TableProps) {
  const columnCount =
    headers.length > 0 ? headers.length : Math.max(...rows.map((row) => row.length))
  const available = columns - GUTTER
  const widths = computeColumnWidths(
    headers,
    rows,
    columnCount,
    available - perColumn * columnCount,
  )

  // Content narrower than the terminal keeps its own width rather than being stretched to fit —
  // a three-column table of short values reads as a table, not as a rule with words at one end.
  // `min` still caps it: a header floor can push a shrunken column past its proportional share.
  const natural = widths.reduce((total, columnWidth) => total + columnWidth, 0)
  const width = Math.min(available, natural + perColumn * columnCount)

  return (
    <Gutter isBox={true} symbol={glyph.dot}>
      <TitledBox fullBleedX={true} width={width}>
        {headers.length === 0 ? null : (
          <Box>
            <Row values={headers} widths={widths} dim />
            <Box flexGrow={1} />
            <Text color={RAIL_COLOR}>│</Text>
          </Box>
        )}
        {headers.length === 0 ? null : (
          <Box height={1}>
            {widths.map((columnWidth, index) => (
              <Text key={index} color={RAIL_COLOR}>
                {'─'.repeat(columnWidth + 2)}
                {/* The last column is closed by the `┤` below, so a rule here would make this
                    row one column wider than the content rows — which Yoga pays for by
                    shrinking the cells and eating a `┼`. */}
                {index === widths.length - 1 ? '' : '┼'}
              </Text>
            ))}
            <Rule color={RAIL_COLOR} />
            <Text color={RAIL_COLOR}>┤</Text>
          </Box>
        )}
        {rows.map((row, index) => {
          const stacked = row.map((value) => value.split('\n'))
          const height = Math.max(1, ...stacked.map((lines) => lines.length))

          return Array.from({ length: height }, (_, line) => (
            <Box key={`row-${index}-${line}`}>
              <Row
                values={stacked.map((lines) => lines[line] ?? '')}
                widths={widths}
                dim={subtext && line > 0}
              />
              <Box flexGrow={1} />
              <Text color={RAIL_COLOR}>│</Text>
            </Box>
          ))
        })}
      </TitledBox>
    </Gutter>
  )
}
