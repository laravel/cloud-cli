import { Flags } from '@oclif/core'
import { oneOf } from '../api/requests.js'
import { metricPeriodValues } from '../api/schema.js'
import type { MetricSeries, WebsocketClusterMetrics } from '../models/types.js'
import { metricLayout, type MetricRow } from '@laravel/baton/utils'
import type { Ui } from '../ui/headless.js'
import { CloudError } from './errors.js'

/**
 * The machinery every `*:metrics` command shares: the period flag, reading a metric off the wire,
 * and turning a number into what it measures.
 *
 * The units are the dashboard's, from `formatMetric` in Cloud's `resources/js/Support/number.ts`,
 * because the API sends bare numbers and that file is the only thing that says what they mean.
 */

export const PERIOD_FLAG = {
  period: Flags.string({
    description: `How far back to look (${metricPeriodValues.join(', ')}). Cloud picks when it is left out`,
  }),
}

type Period = (typeof metricPeriodValues)[number]

/** Checked here so a typo costs no request; the API would refuse it with the same list. */
export function periodQuery(period: string | undefined): { period?: Period } {
  if (period === undefined) {
    return {}
  }

  const chosen = oneOf(metricPeriodValues, period)

  if (chosen === undefined) {
    throw new CloudError(
      `Unknown period [${period}]. Use one of: ${metricPeriodValues.join(', ')}.`,
    )
  }

  return { period: chosen }
}

/**
 * A metric as the wire carries it, or null.
 *
 * Cloud reads each metric separately and answers `{ "error": true }` in place of one it could not
 * read, which the spec does not mention. Anything without the series is treated the same way:
 * a metric that is not there, rather than one that is empty.
 */
export function readSeries(wire: unknown): MetricSeries | null {
  if (typeof wire !== 'object' || wire === null) {
    return null
  }

  const { labels, average, data } = wire as Record<string, unknown>

  if (!Array.isArray(labels) || !Array.isArray(data)) {
    return null
  }

  return {
    labels: labels.map(String),
    // Null for a line with no sample in the period, which is not the same as zero usage.
    average: Array.isArray(average)
      ? average.map((value: unknown) => (typeof value === 'number' ? value : null))
      : [],
    data: data.map((point: unknown) => {
      const { x, y } = (point ?? {}) as { x?: unknown; y?: unknown }

      return {
        x: typeof x === 'string' || typeof x === 'number' ? String(x) : '',
        y: Array.isArray(y) ? y.map((value) => (typeof value === 'number' ? value : null)) : [],
      }
    }),
  }
}

/**
 * A metric Cloud sends as one line — `{ data: [{ x, y }], average | total | current }` — read into
 * the same shape as a series of several, so everything downstream draws and publishes one kind of
 * thing. The line is named after the resource it measures, the way an environment's lines are
 * named after its instances.
 *
 * `figure` is which of the wire's summaries this metric carries. It lands in `average`, the slot
 * an environment's counts already fill with a sum.
 */
export function readLine(
  wire: unknown,
  name: string,
  figure: 'average' | 'total' | 'current',
): MetricSeries | null {
  if (typeof wire !== 'object' || wire === null) {
    return null
  }

  const { data } = wire as Record<string, unknown>
  const summary = (wire as Record<string, unknown>)[figure]

  if (!Array.isArray(data)) {
    return null
  }

  return {
    labels: [name],
    average: typeof summary === 'number' ? [summary] : [],
    data: data.map((point: unknown) => {
      const { x, y } = (point ?? {}) as { x?: unknown; y?: unknown }

      return {
        x: typeof x === 'string' || typeof x === 'number' ? String(x) : '',
        y: [typeof y === 'number' ? y : null],
      }
    }),
  }
}

export type Unit =
  | 'ratio'
  | 'count'
  | 'memory'
  | 'binaryStorage'
  | 'storage'
  | 'perSecond'
  | 'hours'
  | 'milliseconds'
  | 'dollars'

const trim = (value: number, digits: number): string => {
  const fixed = value.toFixed(digits)

  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed
}

/** Thousands as K, M, B — the dashboard's `abbreviate`, with a decimal kept for small values. */
function abbreviate(value: number): string {
  const scales = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ] as const

  for (const [size, suffix] of scales) {
    if (Math.abs(value) >= size) {
      return `${trim(value / size, 1)}${suffix}`
    }
  }

  return trim(value, 1)
}

function storage(value: number): string {
  const scales = [
    [1e9, 'GB'],
    [1e6, 'MB'],
    [1e3, 'KB'],
  ] as const

  for (const [size, suffix] of scales) {
    if (value >= size) {
      return `${trim(value / size, 1)} ${suffix}`
    }
  }

  return `${Math.round(value)} B`
}

export function formatMetric(value: number, unit: Unit): string {
  switch (unit) {
    case 'ratio': {
      const percent = value * 100

      return percent > 0 && percent < 0.1 ? '<0.1%' : `${trim(percent, 1)}%`
    }

    case 'memory':
    case 'binaryStorage': {
      const mebibytes = value / (1024 * 1024)

      return mebibytes >= 1000 ? `${trim(mebibytes / 1024, 1)} GiB` : `${trim(mebibytes, 1)} MiB`
    }

    case 'storage':
      return storage(value)

    case 'perSecond':
      return `${abbreviate(value)}/s`

    case 'hours':
      return `${trim(value, 2)} ${value === 1 ? 'hr' : 'hrs'}`

    case 'milliseconds':
      return value >= 1000 ? `${trim(value / 1000, 1)}s` : `${Math.round(value)}ms`

    case 'count':
      return abbreviate(value)

    // A single request can cost a fraction of a cent, which two decimals would show as free.
    case 'dollars':
      return value > 0 && value < 0.01 ? '<$0.01' : `$${value.toFixed(2)}`
  }
}

const SUMMARY_LABEL = {
  average: 'avg',
  total: 'total',
  current: 'now',
  month: 'this month',
} as const

export type MetricView = {
  title: string
  unit: Unit
  /**
   * What the figure beside each line is. A count is summed over the period, and Cloud already
   * sends the sum in `average` for those; a level is averaged, or read at its latest point where
   * that is the question — how full a disk is now. `month` is a cache's bandwidth, which Cloud
   * totals for the calendar month whatever the period.
   */
  summary: keyof typeof SUMMARY_LABEL
  /**
   * `shared` when the series are one measure on several instances, so they can be compared by
   * eye; `row` when they are different kinds of thing. Drawn against the successful responses
   * beside them, forty 5XXs are a flat line — and they are what someone came to look for.
   */
  scale: 'shared' | 'row'
}

const highestOf = (values: readonly (number | null)[]): number =>
  Math.max(0, ...values.filter((value) => value !== null))

/**
 * The rows `ui.metricChart` draws.
 *
 * A ratio is drawn against 100%, whatever the scale: CPU that never passed 3% should look idle,
 * and against its own peak it would look pinned.
 */
export function chartOf(series: MetricSeries, view: MetricView): MetricRow[] {
  const lines = series.labels.map((name, index) => ({
    name,
    values: series.data.map((point) => point.y[index] ?? null),
    summary: series.average[index],
  }))

  const shared = Math.max(0, ...lines.map((line) => highestOf(line.values)))

  return lines.map(({ name, values, summary }) => {
    const present = values.filter((value) => value !== null)

    return {
      name,
      values,
      ceiling: view.unit === 'ratio' ? 1 : view.scale === 'shared' ? shared : highestOf(values),
      figures: [
        ...(summary === undefined || summary === null
          ? []
          : [[SUMMARY_LABEL[view.summary], formatMetric(summary, view.unit)] as const]),
        ...(present.length === 0
          ? []
          : [['peak', formatMetric(Math.max(...present), view.unit)] as const]),
      ],
    }
  })
}

/**
 * Every metric a command has, a box each, in the order given, with one layout across all of them
 * so the lines start and end in the same place down the timeline. A metric Cloud could not read
 * says so in its box rather than disappearing, so what is missing is visible.
 */
export function showMetrics(
  ui: Ui,
  metrics: readonly { view: MetricView; series: MetricSeries | null }[],
  period: string,
): void {
  const charts = metrics.map(({ view, series }) => ({
    title: view.title,
    rows: series === null ? [] : chartOf(series, view),
    empty: series === null ? 'Unavailable' : 'No data yet',
  }))

  const layout = metricLayout(charts.flatMap((chart) => chart.rows))

  for (const { title, rows, empty } of charts) {
    ui.metricChart(title, rows, { empty, footer: period, layout })
  }
}

/** A cluster and an application are measured the same two ways. */
export const websocketCharts = (
  metrics: Pick<WebsocketClusterMetrics, 'connectionCount' | 'messageRate'>,
): { view: MetricView; series: MetricSeries | null }[] => [
  {
    view: { title: 'Connections', unit: 'count', summary: 'current', scale: 'row' },
    series: metrics.connectionCount,
  },
  {
    view: { title: 'Message rate', unit: 'perSecond', summary: 'average', scale: 'row' },
    series: metrics.messageRate,
  },
]
