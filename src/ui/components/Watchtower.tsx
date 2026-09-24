import { Box, useAnimation, useInput } from 'ink'
import { Text } from './Text.js'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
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
import type {
  Deployment,
  EnvironmentLog,
  EnvironmentStatus,
  MetricSeries,
} from '../../models/types.js'
import { glyph } from '../glyphs.js'
import { graphemes, isCancel } from '../keys.js'
import { sparkline } from '../sparkline.js'
import { truncate } from '../truncate.js'
import { FRAMES, INTERVAL } from './Spinner.js'
import { closedContentWidth, TitledBox } from './TitledBox.js'

/**
 * An environment on one screen, kept current.
 *
 * `deploy:monitor`'s split: the component owns the clocks, the keys and the layout; the caller
 * owns the fetching and hands it over as `read`, so the playground can drive it with no API behind
 * it. Each source runs on its own interval, and one that fails keeps what it last had — a blip
 * must not blank the screen — while the footer says which one failed.
 *
 * The only view here that is not on the timeline. It is drawn on the terminal's alternate screen,
 * full width, and sized to the height: whole panels drop out when the terminal is short, rather
 * than any panel shrinking to say less.
 */

export type Failure = { source: Source; message: string }

export type WatchtowerProps = {
  initial: Watch
  read: (source: Source, watch: Watch) => Promise<Partial<Watch>>
  windowSeconds: number
  includeProbes: boolean
  onDone: () => void
  /** A source that could not be read on the way in, said until it next succeeds. */
  failed?: Failure | null | undefined
  /** Ms between sources' fetches, by source. Only the playground changes them. */
  everyMs?: Record<Source, number> | undefined
}

/** Four tiles need about twenty columns each to say anything useful. */
const TILES_ACROSS = 88

/** One column short of the edge, for the reason `usable()` in `output.tsx` gives. */
const MARGIN = 1

const SPARK = 16

const size = (): { columns: number; rows: number } => ({
  columns: process.stdout.columns || 80,
  rows: process.stdout.rows || 24,
})

export function WatchtowerView({
  initial,
  read,
  windowSeconds,
  includeProbes: probesAtStart,
  onDone,
  failed = null,
  everyMs = EVERY_MS,
}: WatchtowerProps) {
  const { frame } = useAnimation({ interval: INTERVAL })
  const [watch, setWatch] = useState(initial)
  const [includeProbes, setIncludeProbes] = useState(probesAtStart)
  const [slowest, setSlowest] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(failed)
  const [generation, setGeneration] = useState(0)
  const [screen, setScreen] = useState(size)

  // The fetchers read the watch as it stands — failed jobs are counted per queue — and a loop
  // started once cannot see later renders any other way.
  const current = useRef(watch)

  useEffect(() => {
    current.current = watch
  }, [watch])

  useEffect(() => {
    const resize = (): void => setScreen(size())

    process.stdout.on('resize', resize)

    return () => {
      process.stdout.off('resize', resize)
    }
  }, [])

  useInput((input, key) => {
    if (isCancel(input, key)) {
      onDone()

      return
    }

    for (const character of graphemes(input)) {
      if (character === 'q') {
        onDone()

        return
      }

      if (character === 'p') {
        setSlowest((shown) => !shown)
      }

      if (character === 'h') {
        setIncludeProbes((shown) => !shown)
      }

      if (character === 'r') {
        setGeneration((count) => count + 1)
      }
    }
  })

  // The watch arrives already fetched, so the first pass waits out each interval. `r` starts a
  // new generation, which fetches everything at once and then settles back onto the clocks.
  // oxlint-disable-next-line exhaustive-deps
  useEffect(() => {
    let stopped = false
    const timers = new Set<ReturnType<typeof setTimeout>>()

    const schedule = (source: Source, delay: number): void => {
      const timer = setTimeout(() => {
        timers.delete(timer)
        void run(source)
      }, delay)

      timers.add(timer)
    }

    const run = async (source: Source): Promise<void> => {
      try {
        const part = await read(source, current.current)

        if (stopped) {
          return
        }

        setWatch((before) => ({ ...before, ...part }))
        setFailure((shown) => (shown?.source === source ? null : shown))
      } catch (error) {
        if (!stopped) {
          setFailure({ source, message: error instanceof Error ? error.message : String(error) })
        }
      }

      if (!stopped) {
        schedule(source, everyMs[source])
      }
    }

    for (const source of SOURCES) {
      schedule(source, generation === 0 ? everyMs[source] : 0)
    }

    return () => {
      stopped = true
      timers.forEach(clearTimeout)
    }
  }, [generation])

  const traffic = useMemo(() => trafficFor(watch, includeProbes), [watch, includeProbes])
  const width = screen.columns - MARGIN
  const across = width >= TILES_ACROSS ? 4 : 2

  const tiles = [
    <Panel key="traffic" title="Traffic" width={share(width, across, 0)}>
      <TrafficTile traffic={traffic} />
    </Panel>,
    <Panel key="latency" title="Latency" width={share(width, across, 1)}>
      <LatencyTile traffic={traffic} />
    </Panel>,
    <Panel key="capacity" title="Capacity" width={share(width, across, 2 % across)}>
      <CapacityTile watch={watch} />
    </Panel>,
    <Panel key="spend" title="Spend" width={share(width, across, 3 % across)}>
      <SpendTile watch={watch} />
    </Panel>,
  ]

  const tileRows = across === 4 ? [tiles] : [tiles.slice(0, 2), tiles.slice(2)]
  const resources = resourceLines(watch, width)
  const deployment = deploymentLines(headlineDeployment(watch), frame, share(width, 2, 0))
  const paths = pathLines(traffic, slowest, share(width, 2, 1))

  // Header, the blank line under it, the tiles and the footer are always drawn; the rest is
  // offered the height that is left, in order, and takes it only whole. The last row is never
  // used: a frame as tall as the terminal cannot be erased, and Ink repaints it by appending.
  let remaining = screen.rows - 1 - 3 - tileRows.length * 5 - 1

  const showResources = resources.length > 0 && resources.length + 2 <= remaining

  if (showResources) {
    remaining -= resources.length + 2
  }

  const middleHeight = Math.max(deployment.length, paths.length) + 2
  const showMiddle = middleHeight <= remaining

  if (showMiddle) {
    remaining -= middleHeight
  }

  const eventsHeight = remaining - 2

  return (
    <Box flexDirection="column" width={width}>
      <Header watch={watch} width={width} />

      <Box height={1} />

      {tileRows.map((row, index) => (
        <Box key={`tiles-${index}`} gap={1}>
          {row}
        </Box>
      ))}

      {showResources ? (
        <Panel title="Resources" width={width} footer={responsesSummary(watch)}>
          {resources}
        </Panel>
      ) : null}

      {showMiddle ? (
        <Box gap={1}>
          <Panel title="Deployment" width={share(width, 2, 0)}>
            {pad(deployment, middleHeight - 2)}
          </Panel>
          <Panel
            title={slowest ? 'Slowest paths' : 'Busiest paths'}
            width={share(width, 2, 1)}
            footer={traffic?.sampled === true ? 'sampled' : undefined}
          >
            {pad(paths, middleHeight - 2)}
          </Panel>
        </Box>
      ) : null}

      {eventsHeight >= 1 ? (
        <Panel title="Events" width={width} footer={exceptionsSummary(traffic)}>
          {pad(eventLines(traffic, width, eventsHeight), eventsHeight)}
        </Panel>
      ) : null}

      <Footer
        width={width}
        slowest={slowest}
        includeProbes={includeProbes}
        traffic={traffic}
        failure={failure}
        windowSeconds={windowSeconds}
      />
    </Box>
  )
}

/** A row's width split between `count` panels a column apart, the spare columns going left. */
function share(width: number, count: number, index: number): number {
  const inner = width - (count - 1)
  const base = Math.floor(inner / count)

  return base + (index < inner - base * count ? 1 : 0)
}

/**
 * The house box, closed. Nothing here hangs off the rail — there is no timeline to hang it off —
 * so each panel carries its own left edge, and the family resemblance is the rest of it: rounded
 * gray corners, the title dim in the top border, the footer in the bottom one.
 */
function Panel({
  title,
  width,
  footer,
  children,
}: {
  title: string
  width: number
  footer?: string | undefined
  children: ReactNode
}) {
  return (
    <TitledBox title={title} footer={footer} width={width} closed={true}>
      {children}
    </TitledBox>
  )
}

/** The measure inside a panel of this outer width. */
const inside = (panel: number): number => closedContentWidth(panel)

const pad = (lines: ReactNode[], height: number): ReactNode[] => [
  ...lines.slice(0, height),
  ...Array.from({ length: Math.max(0, height - lines.length) }, (_, index) => (
    <Text key={`pad-${index}`}> </Text>
  )),
]

const STATUS: Record<EnvironmentStatus, { symbol: string; color: string; label: string }> = {
  running: { symbol: '●', color: 'green', label: 'Running' },
  deploying: { symbol: '◆', color: 'cyan', label: 'Deploying' },
  hibernating: { symbol: '◐', color: 'gray', label: 'Hibernating' },
  stopped: { symbol: '○', color: 'red', label: 'Stopped' },
}

/** `14:02:09 UTC` — the shape `dateTime` gives a moment, less the date nobody needs here. */
const clock = (at: Date): string => `${at.toISOString().slice(11, 19)} UTC`

function Header({ watch, width }: { watch: Watch; width: number }) {
  const { application, environment } = watch
  const status = STATUS[environment.statusEnum]

  const facts = [
    application.region,
    `PHP ${environment.phpMajorVersion}`,
    environment.nodeVersion === null ? null : `Node ${environment.nodeVersion}`,
    environment.usesOctane ? 'Octane' : null,
    environment.usesHibernation ? 'Scale to zero' : null,
    environment.vanityDomain === '' ? null : environment.vanityDomain,
  ].filter((fact) => fact !== null && fact !== '')

  return (
    <Box flexDirection="column" width={width}>
      <Box justifyContent="space-between" width={width}>
        <Text wrap="truncate-end">
          <Text color="cyan">{application.name}</Text>
          <Text dimColor> › </Text>
          <Text color="cyan">{environment.name}</Text>
        </Text>
        <Box flexShrink={0}>
          <Text color={status.color}>{`${status.symbol} ${status.label}`}</Text>
          <Text dimColor>{`  ${clock(new Date())}`}</Text>
        </Box>
      </Box>
      <Text dimColor wrap="truncate-end">
        {facts.join(' · ')}
      </Text>
    </Box>
  )
}

/** `38ms`, or `1.24s` once it passes a second. */
const ms = (value: number | null): string =>
  value === null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${Math.round(value)}ms`

const rate = (value: number): string => (value >= 10 ? value.toFixed(0) : value.toFixed(1))

/** Past a second at p95 is a problem and past 300ms worth a look, the PHP first pass's lines. */
const latencyColor = (value: number | null): string =>
  value !== null && value >= 1000 ? 'red' : value !== null && value >= 300 ? 'yellow' : 'green'

const Dim = ({ children }: { children: string }) => <Text dimColor>{children}</Text>

function TrafficTile({ traffic }: { traffic: Traffic | null }) {
  const perSecond = traffic === null ? null : requestsPerSecond(traffic)

  if (traffic === null || perSecond === null) {
    return pad([<Dim key="none">No traffic in the window</Dim>], 3)
  }

  const mix = statusMix(traffic)
  const errors = mix.client + mix.server
  const history = rateHistory(traffic, SPARK)

  return (
    <>
      <Text>
        <Text color="green">{rate(perSecond)}</Text>
        <Text dimColor> req/s</Text>
      </Text>
      <Text color="green">{sparkline(history, SPARK, Math.max(0, ...history))}</Text>
      {errors === 0 ? (
        <Dim>No errors</Dim>
      ) : (
        <Text color={mix.server > 0 ? 'red' : 'yellow'}>
          {`${errors} ${errors === 1 ? 'error' : 'errors'} · ${((errors / traffic.requests.length) * 100).toFixed(1)}%`}
        </Text>
      )}
    </>
  )
}

function LatencyTile({ traffic }: { traffic: Traffic | null }) {
  const p50 = traffic === null ? null : percentile(traffic, 0.5)

  if (traffic === null || p50 === null) {
    return pad([<Dim key="none">—</Dim>], 3)
  }

  const p95 = percentile(traffic, 0.95)
  const history = latencyHistory(traffic, SPARK)
  const ceiling = Math.max(0, ...history.filter((value) => value !== null))

  return (
    <>
      <Text>
        <Text color="green">{ms(p50)}</Text>
        <Text dimColor> p50</Text>
      </Text>
      <Text>
        <Text color={latencyColor(p95)}>{ms(p95)}</Text>
        <Text dimColor> p95</Text>
      </Text>
      <Text color="green">{sparkline(history, SPARK, ceiling)}</Text>
    </>
  )
}

function CapacityTile({ watch }: { watch: Watch }) {
  const app = appInstance(watch)
  const replicas = runningReplicas(watch)
  const workers = watch.metrics?.webWorkersCount ?? null
  const active = latest(workers, 'Active')
  const limit = latest(workers, 'Limit')
  const queues = queuesOf(watch).length
  const failed = Object.values(watch.failedJobs).reduce((sum, count) => sum + count, 0)

  return (
    <>
      {app === null ? (
        <Dim>—</Dim>
      ) : (
        <Text>
          <Text color="green">{replicas === null ? '—' : String(replicas)}</Text>
          <Text dimColor>{` of ${app.maxReplicas} replicas`}</Text>
        </Text>
      )}
      {active === null ? (
        <Dim>Workers idle</Dim>
      ) : (
        <Text>
          <Text dimColor>Workers </Text>
          <Text color="green">{String(active)}</Text>
          <Text dimColor>{limit === null ? '' : ` of ${limit}`}</Text>
        </Text>
      )}
      {failed > 0 ? (
        <Text color="red">{`${failed} failed ${failed === 1 ? 'job' : 'jobs'}`}</Text>
      ) : queues > 0 ? (
        <Dim>{`${queues} ${queues === 1 ? 'queue' : 'queues'}, no failed jobs`}</Dim>
      ) : (
        <Text> </Text>
      )}
    </>
  )
}

function SpendTile({ watch }: { watch: Watch }) {
  const usage = watch.usage

  if (usage === null) {
    return pad([<Dim key="none">—</Dim>], 3)
  }

  const credits =
    usage.credits === null || usage.credits.totalCents === 0
      ? null
      : Math.max(0, usage.credits.totalCents - usage.credits.usedCents)

  return (
    <>
      <Text>
        <Text color="green">{centsToDollars(usage.currentSpendCents)}</Text>
        <Text dimColor> this period</Text>
      </Text>
      {usage.bandwidth === null ? (
        <Text> </Text>
      ) : (
        <Text>
          <Text dimColor>Bandwidth </Text>
          <Text color="green">{`${usage.bandwidth.usagePercentage.toFixed(0)}%`}</Text>
        </Text>
      )}
      {usage.alert !== null && usage.alert.remainingPercentage <= 20 ? (
        <Text color="yellow">{`${usage.alert.remainingPercentage.toFixed(0)}% to the alert`}</Text>
      ) : credits === null ? (
        <Text> </Text>
      ) : (
        <Text>
          <Text dimColor>Credits </Text>
          <Text color="green">{centsToDollars(credits)}</Text>
        </Text>
      )}
    </>
  )
}

/** CPU and memory per instance, each a line and where it stands now. */
function resourceLines(watch: Watch, panel: number): ReactNode[] {
  const width = inside(panel)
  const metrics = watch.metrics

  if (metrics === null || metrics.cpuUsage === null) {
    return []
  }

  const labels = metrics.cpuUsage.labels
  const name = Math.min(24, Math.max(0, ...labels.map((label) => label.length)))
  const spark = Math.max(6, Math.floor((width - name - 30) / 2))

  return labels.map((label, index) => (
    <Text key={label} wrap="truncate-end">
      <Text dimColor>{truncate(label, name).padEnd(name + 2)}</Text>
      <Reading label="CPU" series={metrics.cpuUsage} index={index} spark={spark} />
      <Text>{'   '}</Text>
      <Reading label="Memory" series={metrics.memoryUsage} index={index} spark={spark} />
    </Text>
  ))
}

function Reading({
  label,
  series,
  index,
  spark,
}: {
  label: string
  series: MetricSeries | null
  index: number
  spark: number
}) {
  const now = latest(series, index)
  const values = series?.data.map((point) => point.y[index] ?? null) ?? []

  return (
    <Text>
      <Text dimColor>{`${label} `}</Text>
      <Text color="green">{sparkline(values, spark, 1).padEnd(spark)}</Text>
      <Text color="green">{` ${now === null ? '—' : formatMetric(now, 'ratio')}`.padStart(7)}</Text>
    </Text>
  )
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
  const total = series.average.reduce((sum, value) => sum + value, 0)

  return [
    metrics.period,
    `${formatMetric(total, 'count')} responses`,
    `${formatMetric(count('4XX'), 'count')} 4XX`,
    `${formatMetric(count('5XX'), 'count')} 5XX`,
  ]
    .filter((part) => part !== '')
    .join(' · ')
}

function deploymentLines(deployment: Deployment | null, frame: number, panel: number): ReactNode[] {
  const measure = inside(panel)

  if (deployment === null) {
    return [<Dim key="none">No deployments yet</Dim>]
  }

  const running = !deploymentIsFinished(deployment)
  const failed = deploymentHasFailed(deployment)
  const canceled = deployment.status === 'cancelled'
  const label = deploymentStatusLabel(deployment.status)
  const seconds = deploymentSeconds(deployment)

  const symbol = running ? (
    <Text color="cyan">{FRAMES[frame % FRAMES.length]}</Text>
  ) : failed ? (
    glyph.failure
  ) : canceled ? (
    glyph.idle
  ) : (
    glyph.success
  )

  const timing = running
    ? `${duration(seconds)} elapsed`
    : deployment.finishedAt === null
      ? 'Not started'
      : `${duration(seconds)} · ${relativeTime(new Date(deployment.finishedAt), new Date())}`

  return [
    <Text key="status" wrap="truncate-end">
      {symbol}
      <Text>{` ${label}`}</Text>
      <Text dimColor>{`  ${(deployment.commitHash ?? '').slice(0, 7)}`}</Text>
    </Text>,
    <Text key="message" wrap="truncate-end">
      {truncate((deployment.commitMessage ?? '—').split('\n')[0] ?? '—', measure)}
    </Text>,
    <Dim key="timing">
      {truncate(
        [timing, deployment.commitAuthor].filter((part) => part !== null).join(' · '),
        measure,
      )}
    </Dim>,
    ...(deployment.failureReason === null
      ? []
      : [
          <Text key="reason" color="red" wrap="truncate-end">
            {truncate(deployment.failureReason.trim(), measure)}
          </Text>,
        ]),
  ]
}

function pathLines(traffic: Traffic | null, slowest: boolean, panel: number): ReactNode[] {
  const measure = inside(panel)
  const paths: PathStats[] =
    traffic === null ? [] : slowest ? slowestPaths(traffic, 4) : busiestPaths(traffic, 4)

  if (paths.length === 0) {
    return [<Dim key="none">No requests in the window</Dim>]
  }

  return paths.map((path) => {
    const figures = `${String(path.count).padStart(5)}  ${ms(path.p95).padStart(7)} p95`

    return (
      <Box key={path.path} justifyContent="space-between" width={measure}>
        <Text wrap="truncate-end">
          {truncate(path.path, Math.max(10, measure - figures.length - 2))}
        </Text>
        <Text dimColor>{figures}</Text>
      </Box>
    )
  })
}

function eventLines(traffic: Traffic | null, panel: number, height: number): ReactNode[] {
  const measure = inside(panel)
  const events = traffic?.events.slice(0, height) ?? []

  if (events.length === 0) {
    return [<Dim key="none">No application or system logs in the window</Dim>]
  }

  return events.map((event, index) => (
    <EventLine key={`event-${index}`} event={event} width={measure} />
  ))
}

function EventLine({ event, width }: { event: EnvironmentLog; width: number }) {
  const thrown = event.type === 'exception' ? event.data?.['class'] : undefined
  const first = event.message.split('\n')[0] ?? event.message
  const message = typeof thrown === 'string' && thrown !== '' ? `${thrown} ${first}` : first
  const at = Number.isNaN(Date.parse(event.loggedAt)) ? '' : clock(new Date(event.loggedAt))

  return (
    <Text wrap="truncate-end">
      <Text dimColor>{`${at}  `}</Text>
      <Text color={typeColor(event.type)}>{logLabel(event.type).padEnd(12)}</Text>
      <Text>{truncate(message.trim(), Math.max(10, width - at.length - 14))}</Text>
    </Text>
  )
}

function exceptionsSummary(traffic: Traffic | null): string | undefined {
  const count = traffic?.events.filter((event) => event.type === 'exception').length ?? 0

  return count === 0 ? undefined : `${count} ${count === 1 ? 'exception' : 'exceptions'}`
}

function Footer({
  width,
  slowest,
  includeProbes,
  traffic,
  failure,
  windowSeconds,
}: {
  width: number
  slowest: boolean
  includeProbes: boolean
  traffic: Traffic | null
  failure: Failure | null
  windowSeconds: number
}) {
  const keys = [
    'q quit',
    `p ${slowest ? 'busiest' : 'slowest'}`,
    `h ${includeProbes ? 'hide' : 'show'} health checks`,
    'r refresh',
  ].join(' · ')

  return (
    <Box justifyContent="space-between" width={width}>
      <Box flexShrink={0}>
        <Dim>{keys}</Dim>
      </Box>
      <Box marginLeft={2}>{freshness(traffic, failure, includeProbes, windowSeconds)}</Box>
    </Box>
  )
}

/** Logs trail real time, so how far behind they are is said rather than implying live. */
function freshness(
  traffic: Traffic | null,
  failure: Failure | null,
  includeProbes: boolean,
  windowSeconds: number,
): ReactNode {
  if (failure !== null) {
    return (
      <Text color="yellow" wrap="truncate-end">
        {`▲ Could not read ${SOURCE_NAMES[failure.source]}: ${failure.message}`}
      </Text>
    )
  }

  if (traffic === null || traffic.newestAt === null) {
    return <Dim>{`No logs in the last ${windowSeconds} seconds`}</Dim>
  }

  const behind = Math.max(0, Math.round((Date.now() - Date.parse(traffic.newestAt)) / 1000))
  const hidden =
    traffic.probes > 0 && !includeProbes
      ? `${traffic.probes} health ${traffic.probes === 1 ? 'check' : 'checks'} hidden · `
      : ''

  return (
    <Text dimColor wrap="truncate-end">
      {`${hidden}Logs ${behind < 60 ? `${behind}s` : `${Math.round(behind / 60)}m`} behind`}
    </Text>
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
