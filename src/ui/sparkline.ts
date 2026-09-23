import stringWidth from 'string-width'

/**
 * A series drawn as one line of block characters.
 *
 * Kept free of Ink so it can be tested as strings. The component only lays the result out.
 */

const LEVELS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'] as const

/**
 * `values` squeezed into `width` characters, each scaled against `ceiling`.
 *
 * A bucket takes its highest value, not its mean: a metric is read for its spikes, and averaging
 * a hundred points into one character is how a minute at full CPU disappears. A bucket with no
 * values at all — the metric had nothing to say for that stretch — is a space, so a gap reads as a
 * gap rather than as zero.
 */
export function sparkline(
  values: readonly (number | null)[],
  width: number,
  ceiling: number,
): string {
  if (values.length === 0 || width <= 0) {
    return ''
  }

  const columns = Math.min(width, values.length)
  let line = ''

  for (let column = 0; column < columns; column++) {
    const start = Math.floor((column * values.length) / columns)
    const end = Math.floor(((column + 1) * values.length) / columns)
    const bucket = values.slice(start, Math.max(end, start + 1)).filter((value) => value !== null)

    line += bucket.length === 0 ? ' ' : level(Math.max(...bucket), ceiling)
  }

  return line
}

function level(value: number, ceiling: number): string {
  if (ceiling <= 0 || value <= 0) {
    return LEVELS[0]
  }

  const index = Math.round((Math.min(value, ceiling) / ceiling) * (LEVELS.length - 1))

  return LEVELS[index] ?? LEVELS[0]
}

export type MetricRow = {
  name: string
  values: readonly (number | null)[]
  /** Label and value pairs, such as `avg` and `23%`; the label is dim and the value is not. */
  figures: readonly (readonly [label: string, value: string])[]
  /** The value the tallest bar stands for. */
  ceiling: number
}

/**
 * Column widths, which a run of charts shares so their lines start and end in the same place down
 * the timeline. Each box works its own out when it is drawn alone.
 */
export type MetricLayout = {
  name: number
  figures: readonly number[]
}

const NAME_MAX = 16

export const figureText = ([label, value]: readonly [string, string]): string => `${label} ${value}`

export function metricLayout(rows: readonly MetricRow[]): MetricLayout {
  const columns = Math.max(0, ...rows.map((row) => row.figures.length))

  return {
    name: Math.min(NAME_MAX, Math.max(0, ...rows.map((row) => stringWidth(row.name)))),
    figures: Array.from({ length: columns }, (_, column) =>
      Math.max(
        0,
        ...rows.map((row) => {
          const figure = row.figures[column]

          return figure === undefined ? 0 : stringWidth(figureText(figure))
        }),
      ),
    ),
  }
}

/** The gap between a chart's columns. */
export const GAP = 2

/**
 * Everything on a row but the sparkline: the box's padding and right border, the name, the
 * figures, and the gaps between them.
 */
export const layoutWidth = (layout: MetricLayout): number =>
  2 +
  layout.name +
  GAP * 2 +
  layout.figures.reduce((sum, column) => sum + column, 0) +
  GAP * Math.max(0, layout.figures.length - 1)
