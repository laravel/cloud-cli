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
  const width = columns - GUTTER
  const widths = computeColumnWidths(headers, rows, columnCount, width - perColumn * columnCount)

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
                {index === widths.length - 1 ? '─' : '┼'}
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
