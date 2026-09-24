import { Box } from 'ink'
import { Text } from './Text.js'
import stringWidth from 'string-width'
import { glyph } from '../glyphs.js'
import {
  figureText,
  GAP,
  layoutWidth,
  metricLayout,
  sparkline,
  type MetricLayout,
  type MetricRow,
} from '../sparkline.js'
import { truncate } from '../truncate.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * One metric: a row per series, each a name, a sparkline and a few figures.
 */

export type MetricChartProps = {
  title: string
  rows: readonly MetricRow[]
  /** Said in place of the rows when there are none. */
  empty: string
  footer?: string | undefined
  layout?: MetricLayout | undefined
  width: number
}

const SPARK_MIN = 8

export function MetricChart({ title, rows, empty, footer, layout, width }: MetricChartProps) {
  const columns = layout ?? metricLayout(rows)
  const sparkWidth = Math.max(SPARK_MIN, width - layoutWidth(columns))

  return (
    <Gutter isBox={true} symbol={glyph.dot}>
      <TitledBox title={title} footer={footer} width={width}>
        {rows.length === 0 ? <Text dimColor>{empty}</Text> : null}
        {rows.map((row, index) => (
          <Box key={`row-${index}`}>
            <Text dimColor>{truncate(row.name, columns.name).padEnd(columns.name + GAP)}</Text>
            <Text color="green">
              {sparkline(row.values, sparkWidth, row.ceiling).padEnd(sparkWidth + GAP)}
            </Text>
            {row.figures.map((figure, column) => {
              const [label, value] = figure
              const pad = (columns.figures[column] ?? 0) - stringWidth(figureText(figure))

              return (
                <Text key={label}>
                  {column === 0 ? '' : ' '.repeat(GAP)}
                  <Text dimColor>{label} </Text>
                  <Text color="green">{value}</Text>
                  {' '.repeat(Math.max(0, pad))}
                </Text>
              )
            })}
          </Box>
        ))}
      </TitledBox>
    </Gutter>
  )
}
