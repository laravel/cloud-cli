import {
  beside,
  closedContentWidth,
  dim,
  FRAMES,
  glyph,
  INTERVAL,
  paint,
  titledBox,
  type Color,
  type Lines,
  type Style,
  type View,
  width as widthOf,
  wrap,
} from '@laravel/baton/components'
import { raw, sparkline, truncate } from '@laravel/baton/utils'
import { centsToDollars, duration, relativeTime } from '../../core/format.js'
import { formatMetric } from '../../core/metrics.js'
import {
  busiestPaths,
  latencyHistory,
  percentile,
  rateHistory,
  requestsPerSecond,
  slowestPaths,
  statusMix,
  type PathStats,
  type Traffic,
} from '../../core/traffic.js'
import {
  appInstance,
  EVERY_MS,
  headlineDeployment,
  latest,
  queuesOf,
  runningReplicas,
  SOURCES,
  trafficFor,
  type Source,
  type Watch,
} from '../../core/watchtower.js'
import {
  deploymentHasFailed,
  deploymentIsFinished,
  deploymentSeconds,
  deploymentStatusLabel,
} from '../../models/deployment.js'
import { logLabel, typeColor } from '../../models/environment-log.js'
import { runsPhp } from '../../models/environment.js'
import type {
  Deployment,
  EnvironmentLog,
  EnvironmentStatus,
  MetricSeries,
} from '../../models/types.js'
import { line, spread, type Span } from './line.js'

/**
 * An environment on one screen, kept current.
 *
 * `deploy:monitor`'s split: the view owns the clocks, the keys and the layout; the caller owns the
 * fetching and hands it over as `read`. Each source runs on its own interval, and one that fails
 * keeps what it last had — a blip must not blank the screen — while the footer says which one
 * failed.
 *
 * The only view here that is not on the timeline. It is drawn on the terminal's alternate screen,
 * full width, and sized to the height: whole panels drop out when the terminal is short, rather
 * than any panel shrinking to say less.
 */

export type Failure = { source: Source; message: string }

export type WatchtowerOptions = {
  initial: Watch
  read: (source: Source, watch: Watch) => Promise<Partial<Watch>>
  windowSeconds: number
  includeProbes: boolean
  /** A source that could not be read on the way in, said until it next succeeds. */
  failed?: Failure | null | undefined
}

type WatchtowerState = {
  frame: number
  watch: Watch
  includeProbes: boolean
  slowest: boolean
  failure: Failure | null
}

/** Four tiles need about twenty columns each to say anything useful. */
const TILES_ACROSS = 88

/** One column short of the edge, for the reason `usable()` in Baton's `screen.ts` gives. */
const MARGIN = 1

const SPARK = 16

/** The rows a closed panel spends on its top and bottom borders. */
const FRAME = 2

/** Every tile says three things. */
const TILE_LINES = 3

const rows = (): number => process.stdout.rows || 24

export function watchtower({
  initial,
  read,
  windowSeconds,
  includeProbes,
  failed = null,
}: WatchtowerOptions): View<WatchtowerState, void> {
  // `r` reaches the fetch loop through this, which `start` points at the loop it is running.
  let refresh = (): void => {}

  // The spinner redraws the screen every frame, and reading the logs into traffic is the costly
  // part of a frame; it changes only with the watch or the health-check toggle.
  let traffic: { watch: Watch; includeProbes: boolean; value: Traffic | null } | undefined

  const trafficOf = (state: WatchtowerState): Traffic | null => {
    if (traffic?.watch !== state.watch || traffic.includeProbes !== state.includeProbes) {
      traffic = {
        watch: state.watch,
        includeProbes: state.includeProbes,
        value: trafficFor(state.watch, state.includeProbes),
      }
    }

    return traffic.value
  }

  return {
    state: { frame: 0, watch: initial, includeProbes, slowest: false, failure: failed },
    render: (state, columns) =>
      screen(state, trafficOf(state), columns - MARGIN, rows(), windowSeconds),
    keypress: (state, input, _key, done) => {
      if (input === 'q') {
        done()

        return state
      }

      if (input === 'p') {
        return { ...state, slowest: !state.slowest }
      }

      if (input === 'h') {
        return { ...state, includeProbes: !state.includeProbes }
      }

      if (input === 'r') {
        refresh()
      }

      return state
    },
    start: ({ state, update }) => {
      /** Every source on its own clock: the first look straight away, or after its interval. */
      const sources = (now: boolean): (() => void) => {
        let stopped = false
        const timers = new Set<ReturnType<typeof setTimeout>>()

        const schedule = (source: Source, delay: number): void => {
          const timer = setTimeout(() => {
            timers.delete(timer)
            void look(source)
          }, delay)

          timers.add(timer)
        }

        const look = async (source: Source): Promise<void> => {
          try {
            // The fetchers read the watch as it stands — failed jobs are counted per queue.
            const part = await read(source, state().watch)

            if (stopped) {
              return
            }

            update((current) => ({
              ...current,
              watch: { ...current.watch, ...part },
              failure: current.failure?.source === source ? null : current.failure,
            }))
          } catch (error) {
            if (!stopped) {
              update((current) => ({
                ...current,
                failure: {
                  source,
                  message: error instanceof Error ? error.message : String(error),
                },
              }))
            }
          }

          if (!stopped) {
            schedule(source, EVERY_MS[source])
          }
        }

        for (const source of SOURCES) {
          schedule(source, now ? 0 : EVERY_MS[source])
        }

        return () => {
          stopped = true
          timers.forEach(clearTimeout)
        }
      }

      const animation = setInterval(
        () => update((current) => ({ ...current, frame: current.frame + 1 })),
        INTERVAL,
      )

      // The watch arrives already fetched, so the first pass waits out each interval. `r` starts a
      // new generation, which fetches everything at once and then settles back onto the clocks.
      let stop = sources(false)

      refresh = () => {
        stop()
        stop = sources(true)
      }

      return () => {
        clearInterval(animation)
        stop()
      }
    },
  }
}

function screen(
  state: WatchtowerState,
  traffic: Traffic | null,
  width: number,
  height: number,
  windowSeconds: number,
): Lines {
  const { watch, slowest, failure, frame } = state
  const across = width >= TILES_ACROSS ? 4 : 2

  const tiles = [
    panel(
      'Traffic',
      share(width, across, 0),
      trafficTile(traffic, inside(share(width, across, 0))),
    ),
    panel(
      'Latency',
      share(width, across, 1),
      latencyTile(traffic, inside(share(width, across, 1))),
    ),
    panel(
      'Capacity',
      share(width, across, 2 % across),
      capacityTile(watch, inside(share(width, across, 2 % across))),
    ),
    panel(
      'Spend',
      share(width, across, 3 % across),
      spendTile(watch, inside(share(width, across, 3 % across))),
    ),
  ]

  const tileRows = across === 4 ? [tiles] : [tiles.slice(0, 2), tiles.slice(2)]
  const resources = resourceLines(watch, width)
  const deployment = deploymentLines(headlineDeployment(watch), frame, share(width, 2, 0))
  const paths = pathLines(traffic, slowest, share(width, 2, 1))

  // Header, the blank line under it, the tiles and the footer are always drawn; the rest is
  // offered the height that is left, in order, and takes it only whole. The last row is never
  // used: a frame as tall as the terminal cannot be erased once the terminal has scrolled it.
  let remaining = height - 1 - 3 - tileRows.length * (TILE_LINES + FRAME) - 1

  const showResources = resources.length > 0 && resources.length + FRAME <= remaining

  if (showResources) {
    remaining -= resources.length + FRAME
  }

  const middleHeight = Math.max(deployment.length, paths.length) + FRAME
  const showMiddle = middleHeight <= remaining

  if (showMiddle) {
    remaining -= middleHeight
  }

  const eventsHeight = remaining - FRAME

  return [
    ...header(watch, width),
    '',
    ...tileRows.flatMap((row) => side(row, width, across)),
    ...(showResources ? panel('Resources', width, resources, responsesSummary(watch)) : []),
    ...(showMiddle
      ? side(
          [
            panel('Deployment', share(width, 2, 0), pad(deployment, middleHeight - FRAME)),
            panel(
              slowest ? 'Slowest paths' : 'Busiest paths',
              share(width, 2, 1),
              pad(paths, middleHeight - FRAME),
              traffic?.sampled === true ? 'sampled' : undefined,
            ),
          ],
          width,
          2,
        )
      : []),
    ...(eventsHeight >= 1
      ? panel(
          'Events',
          width,
          pad(eventLines(traffic, width, eventsHeight), eventsHeight),
          exceptionsSummary(traffic),
        )
      : []),
    footer(width, state, traffic, failure, windowSeconds),
  ]
}

/** Panels in a row, a column apart. */
const side = (panels: readonly Lines[], width: number, count: number): Lines =>
  beside(...panels.map((lines, index) => ({ lines, width: share(width, count, index) + 1 })))

/** A row's width split between `count` panels a column apart, the spare columns going left. */
function share(width: number, count: number, index: number): number {
  const inner = width - (count - 1)
  const base = Math.floor(inner / count)

  return base + (index < inner % count ? 1 : 0)
}

const panel = (title: string, width: number, content: Lines, footer?: string): Lines =>
  titledBox(content, { title, footer, width, closed: true })

/** The measure inside a panel of this outer width. */
const inside = (panel: number): number => closedContentWidth(panel)

const pad = (lines: Lines, height: number): Lines => [
  ...lines.slice(0, height),
  ...Array.from({ length: Math.max(0, height - lines.length) }, () => ''),
]

/** One style for the whole line, cut to fit. */
const styled = (text: string, style: Style, columns: number): string =>
  line([[text, style]], columns)

const green = (text: string): Span => [text, { color: 'green' }]
const dimmed = (text: string): Span => [text, { dim: true }]

const STATUS: Record<EnvironmentStatus, { symbol: string; color: Color; label: string }> = {
  running: { symbol: '●', color: 'green', label: 'Running' },
  deploying: { symbol: '◆', color: 'cyan', label: 'Deploying' },
  hibernating: { symbol: '◐', color: 'gray', label: 'Hibernating' },
  stopped: { symbol: '○', color: 'red', label: 'Stopped' },
}

/** `14:02:09 UTC` — the shape `dateTime` gives a moment, less the date nobody needs here. */
const clock = (at: Date): string => `${at.toISOString().slice(11, 19)} UTC`

function header(watch: Watch, width: number): Lines {
  const { application, environment } = watch
  const status = STATUS[environment.statusEnum]

  const facts = [
    application.region,
    runsPhp(environment) ? `PHP ${environment.phpMajorVersion}` : null,
    environment.nodeVersion === null ? null : `Node ${environment.nodeVersion}`,
    environment.usesOctane ? 'Octane' : null,
    environment.usesHibernation ? 'Scale to zero' : null,
    environment.vanityDomain === '' ? null : environment.vanityDomain,
  ].filter((fact) => fact !== null && fact !== '')

  const right = `${paint(`${status.symbol} ${status.label}`, { color: status.color })}${dim(`  ${clock(new Date())}`)}`
  const left = line(
    [[application.name, { color: 'cyan' }], dimmed(' › '), [environment.name, { color: 'cyan' }]],
    Math.max(0, width - widthOf(right) - 1),
  )

  return [spread(left, right, width), dim(truncate(facts.join(' · '), width))]
}

/** `38ms`, or `1.24s` once it passes a second. */
const ms = (value: number | null): string =>
  value === null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${Math.round(value)}ms`

const rate = (value: number): string => (value >= 10 ? value.toFixed(0) : value.toFixed(1))

/** Past a second at p95 is a problem and past 300ms worth a look. */
const latencyColor = (value: number | null): Color =>
  value !== null && value >= 1000 ? 'red' : value !== null && value >= 300 ? 'yellow' : 'green'

function trafficTile(traffic: Traffic | null, measure: number): Lines {
  const perSecond = traffic === null ? null : requestsPerSecond(traffic)

  if (traffic === null || perSecond === null) {
    return pad(wrap(dim('No traffic in the window'), measure), TILE_LINES)
  }

  const mix = statusMix(traffic)
  const errors = mix.client + mix.server
  const history = rateHistory(traffic, SPARK)

  return [
    line([green(rate(perSecond)), dimmed(' req/s')], measure),
    styled(sparkline(history, SPARK, Math.max(0, ...history)), { color: 'green' }, measure),
    errors === 0
      ? styled('No errors', { dim: true }, measure)
      : styled(
          `${errors} ${errors === 1 ? 'error' : 'errors'} · ${((errors / traffic.requests.length) * 100).toFixed(1)}%`,
          { color: mix.server > 0 ? 'red' : 'yellow' },
          measure,
        ),
  ]
}

function latencyTile(traffic: Traffic | null, measure: number): Lines {
  const p50 = traffic === null ? null : percentile(traffic, 0.5)

  if (traffic === null || p50 === null) {
    return pad([dim('—')], TILE_LINES)
  }

  const p95 = percentile(traffic, 0.95)
  const history = latencyHistory(traffic, SPARK)
  const ceiling = Math.max(0, ...history.filter((value) => value !== null))

  return [
    line([green(ms(p50)), dimmed(' p50')], measure),
    line([[ms(p95), { color: latencyColor(p95) }], dimmed(' p95')], measure),
    styled(sparkline(history, SPARK, ceiling), { color: 'green' }, measure),
  ]
}

function capacityTile(watch: Watch, measure: number): Lines {
  const app = appInstance(watch)
  const replicas = runningReplicas(watch)
  const workers = watch.metrics?.webWorkersCount ?? null
  const active = latest(workers, 'Active')
  const limit = latest(workers, 'Limit')
  const queues = queuesOf(watch).length
  const failed = Object.values(watch.failedJobs).reduce((sum, count) => sum + count, 0)

  return [
    app === null
      ? dim('—')
      : line(
          [
            green(replicas === null ? '—' : String(replicas)),
            dimmed(` of ${app.maxReplicas} replicas`),
          ],
          measure,
        ),
    active === null
      ? styled('Workers idle', { dim: true }, measure)
      : line(
          [dimmed('Workers '), green(String(active)), dimmed(limit === null ? '' : ` of ${limit}`)],
          measure,
        ),
    failed > 0
      ? styled(`${failed} failed ${failed === 1 ? 'job' : 'jobs'}`, { color: 'red' }, measure)
      : queues > 0
        ? styled(
            `${queues} ${queues === 1 ? 'queue' : 'queues'}, no failed jobs`,
            { dim: true },
            measure,
          )
        : '',
  ]
}

function spendTile(watch: Watch, measure: number): Lines {
  const usage = watch.usage

  if (usage === null) {
    return pad([dim('—')], TILE_LINES)
  }

  const credits =
    usage.credits === null || usage.credits.totalCents === 0
      ? null
      : Math.max(0, usage.credits.totalCents - usage.credits.usedCents)

  return [
    line([green(centsToDollars(usage.currentSpendCents)), dimmed(' this period')], measure),
    usage.bandwidth === null
      ? ''
      : line(
          [dimmed('Bandwidth '), green(`${usage.bandwidth.usagePercentage.toFixed(0)}%`)],
          measure,
        ),
    usage.alert !== null && usage.alert.remainingPercentage <= 20
      ? styled(
          `${usage.alert.remainingPercentage.toFixed(0)}% to the alert`,
          { color: 'yellow' },
          measure,
        )
      : credits === null
        ? ''
        : line([dimmed('Credits '), green(centsToDollars(credits))], measure),
  ]
}

/** CPU and memory per instance, each a line and where it stands now. */
function resourceLines(watch: Watch, panel: number): Lines {
  const width = inside(panel)
  const metrics = watch.metrics

  if (metrics === null || metrics.cpuUsage === null) {
    return []
  }

  const labels = metrics.cpuUsage.labels
  const name = Math.min(24, Math.max(0, ...labels.map((label) => label.length)))
  const spark = Math.max(6, Math.floor((width - name - 30) / 2))

  return labels.map((label, index) =>
    line(
      [
        dimmed(truncate(label, name).padEnd(name + 2)),
        ...reading('CPU', metrics.cpuUsage, index, spark),
        '   ',
        ...reading('Memory', metrics.memoryUsage, index, spark),
      ],
      width,
    ),
  )
}

function reading(label: string, series: MetricSeries | null, index: number, spark: number): Span[] {
  const now = latest(series, index)
  const values = series?.data.map((point) => point.y[index] ?? null) ?? []

  return [
    dimmed(`${label} `),
    green(sparkline(values, spark, 1).padEnd(spark)),
    green(` ${now === null ? '—' : formatMetric(now, 'ratio')}`.padStart(7)),
  ]
}

/** `24h · 12.4K responses · 3 4XX · 0 5XX`, off the metric Cloud buckets rather than the logs. */
function responsesSummary(watch: Watch): string | undefined {
  const metrics = watch.metrics
  const series = metrics?.httpResponseCount ?? null

  if (metrics === null || series === null) {
    return metrics?.period || undefined
  }

  // A count's `average` carries its sum over the period.
  const count = (label: string): number => series.average[series.labels.indexOf(label)] ?? 0
  const total = series.average.reduce<number>((sum, value) => sum + (value ?? 0), 0)

  return [
    metrics.period,
    `${formatMetric(total, 'count')} responses`,
    `${formatMetric(count('4XX'), 'count')} 4XX`,
    `${formatMetric(count('5XX'), 'count')} 5XX`,
  ]
    .filter((part) => part !== '')
    .join(' · ')
}

function deploymentLines(deployment: Deployment | null, frame: number, panel: number): Lines {
  const measure = inside(panel)

  if (deployment === null) {
    return [styled('No deployments yet', { dim: true }, measure)]
  }

  const running = !deploymentIsFinished(deployment)
  const failed = deploymentHasFailed(deployment)
  const canceled = deployment.status === 'cancelled'
  const label = deploymentStatusLabel(deployment.status)
  const seconds = deploymentSeconds(deployment)

  const symbol = running
    ? paint(FRAMES[frame % FRAMES.length] ?? '', { color: 'cyan' })
    : failed
      ? glyph.failure
      : canceled
        ? glyph.idle
        : glyph.success

  const timing = running
    ? `${duration(seconds)} elapsed`
    : deployment.finishedAt === null
      ? 'Not started'
      : `${duration(seconds)} · ${relativeTime(new Date(deployment.finishedAt), new Date())}`

  return [
    line(
      [raw(symbol), ` ${label}`, dimmed(`  ${(deployment.commitHash ?? '').slice(0, 7)}`)],
      measure,
    ),
    styled((deployment.commitMessage ?? '—').split('\n')[0] ?? '—', {}, measure),
    styled(
      [timing, deployment.commitAuthor].filter((part) => part !== null).join(' · '),
      { dim: true },
      measure,
    ),
    ...(deployment.failureReason === null
      ? []
      : [styled(deployment.failureReason.trim(), { color: 'red' }, measure)]),
  ]
}

function pathLines(traffic: Traffic | null, slowest: boolean, panel: number): Lines {
  const measure = inside(panel)
  const paths: PathStats[] =
    traffic === null ? [] : slowest ? slowestPaths(traffic, 4) : busiestPaths(traffic, 4)

  if (paths.length === 0) {
    return [styled('No requests in the window', { dim: true }, measure)]
  }

  return paths.map((path) => {
    const figures = `${String(path.count).padStart(5)}  ${ms(path.p95).padStart(7)} p95`

    return spread(
      styled(path.path, {}, Math.max(10, measure - figures.length - 2)),
      dim(figures),
      measure,
    )
  })
}

function eventLines(traffic: Traffic | null, panel: number, height: number): Lines {
  const measure = inside(panel)
  const events = traffic?.events.slice(0, height) ?? []

  if (events.length === 0) {
    return [styled('No application or system logs in the window', { dim: true }, measure)]
  }

  return events.map((event) => eventLine(event, measure))
}

function eventLine(event: EnvironmentLog, width: number): string {
  const thrown = event.type === 'exception' ? event.data?.['class'] : undefined
  const first = event.message.split('\n')[0] ?? event.message
  const message = typeof thrown === 'string' && thrown !== '' ? `${thrown} ${first}` : first
  const at = Number.isNaN(Date.parse(event.loggedAt)) ? '' : clock(new Date(event.loggedAt))

  return line(
    [
      dimmed(`${at}  `),
      [logLabel(event.type).padEnd(12), { color: typeColor(event.type) }],
      truncate(message.trim(), Math.max(10, width - at.length - 14)),
    ],
    width,
  )
}

function exceptionsSummary(traffic: Traffic | null): string | undefined {
  const count = traffic?.events.filter((event) => event.type === 'exception').length ?? 0

  return count === 0 ? undefined : `${count} ${count === 1 ? 'exception' : 'exceptions'}`
}

function footer(
  width: number,
  state: WatchtowerState,
  traffic: Traffic | null,
  failure: Failure | null,
  windowSeconds: number,
): string {
  const keys = [
    'q quit',
    `p ${state.slowest ? 'busiest' : 'slowest'}`,
    `h ${state.includeProbes ? 'hide' : 'show'} health checks`,
    'r refresh',
  ].join(' · ')

  const room = Math.max(0, width - keys.length - 2)

  return spread(
    dim(keys),
    freshness(traffic, failure, state.includeProbes, windowSeconds, room),
    width,
  )
}

/** Logs trail real time, so how far behind they are is said rather than implying live. */
function freshness(
  traffic: Traffic | null,
  failure: Failure | null,
  includeProbes: boolean,
  windowSeconds: number,
  room: number,
): string {
  if (failure !== null) {
    return styled(
      `▲ Could not read ${SOURCE_NAMES[failure.source]}: ${failure.message}`,
      { color: 'yellow' },
      room,
    )
  }

  if (traffic === null || traffic.newestAt === null) {
    return styled(`No logs in the last ${windowSeconds} seconds`, { dim: true }, room)
  }

  const behind = Math.max(0, Math.round((Date.now() - Date.parse(traffic.newestAt)) / 1000))
  const hidden =
    traffic.probes > 0 && !includeProbes
      ? `${traffic.probes} health ${traffic.probes === 1 ? 'check' : 'checks'} hidden · `
      : ''

  return styled(
    `${hidden}Logs ${behind < 60 ? `${behind}s` : `${Math.round(behind / 60)}m`} behind`,
    { dim: true },
    room,
  )
}

const SOURCE_NAMES: Record<Source, string> = {
  environment: 'the environment',
  instances: 'instances',
  deployments: 'deployments',
  metrics: 'metrics',
  failedJobs: 'failed jobs',
  logs: 'logs',
  usage: 'usage',
}
