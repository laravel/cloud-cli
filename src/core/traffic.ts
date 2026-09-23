import type { EnvironmentLog } from '../models/types.js'

/**
 * Live traffic, worked out from an environment's access logs.
 *
 * The metrics endpoint buckets HTTP counts at around twenty minutes, which is far too coarse to
 * watch. Access logs arrive one per request, so rate, latency and the status mix all come from
 * them instead — over a window of the last couple of minutes, rebuilt whole on every fetch. The
 * log API can deliver an entry late, and replacing the window rather than adding to it is what
 * keeps a late one from being missed.
 */

export type Request = {
  /** Epoch milliseconds. */
  at: number
  status: number
  ms: number
  method: string
  path: string
}

export type Traffic = {
  /** Oldest first. */
  requests: Request[]
  /** Everything that is not an access log, newest first. */
  events: EnvironmentLog[]
  /** Health checks seen, whether or not they were counted. */
  probes: number
  includesProbes: boolean
  /** The walk back through the pages stopped before it covered the window. */
  sampled: boolean
  /** ISO 8601. Logs trail real time, so how far behind they are is shown rather than hidden. */
  newestAt: string | null
}

export type StatusMix = { ok: number; redirect: number; client: number; server: number }

export type PathStats = { path: string; count: number; p95: number }

const number = (data: Record<string, unknown> | null, key: string): number => {
  const value = data?.[key]

  return typeof value === 'number' ? value : 0
}

const text = (data: Record<string, unknown> | null, key: string): string => {
  const value = data?.[key]

  return typeof value === 'string' ? value : ''
}

/**
 * Kubernetes readiness probes hit every environment on a timer. Counted as traffic they make an
 * idle application look busy and pin its latency at nothing.
 */
const isProbe = (log: EnvironmentLog): boolean =>
  text(log.data, 'user_agent').startsWith('kube-probe') ||
  (text(log.data, 'path') || log.message).includes('/healthz-')

export function trafficOf(
  logs: readonly EnvironmentLog[],
  options: { includeProbes: boolean; sampled: boolean },
): Traffic {
  const requests: Request[] = []
  const events: EnvironmentLog[] = []
  let probes = 0
  let newest: number | null = null

  for (const log of logs) {
    const at = Date.parse(log.loggedAt)

    if (!Number.isNaN(at) && (newest === null || at > newest)) {
      newest = at
    }

    if (log.type !== 'access') {
      events.push(log)

      continue
    }

    if (isProbe(log)) {
      probes += 1

      if (!options.includeProbes) {
        continue
      }
    }

    requests.push({
      at,
      status: number(log.data, 'status'),
      ms: number(log.data, 'duration_ms'),
      method: text(log.data, 'method'),
      path: text(log.data, 'path') || '—',
    })
  }

  return {
    requests: requests.filter((request) => !Number.isNaN(request.at)).sort((a, b) => a.at - b.at),
    events: events.sort((a, b) => Date.parse(b.loggedAt) - Date.parse(a.loggedAt)),
    probes,
    includesProbes: options.includeProbes,
    sampled: options.sampled,
    newestAt: newest === null ? null : new Date(newest).toISOString(),
  }
}

/**
 * Seconds the requests actually span. Rates divide by this rather than by the window asked for,
 * so a sampled or lagging fetch still gives an honest number.
 */
export function spanSeconds(traffic: Traffic): number {
  const first = traffic.requests[0]
  const last = traffic.requests.at(-1)

  if (first === undefined || last === undefined || traffic.requests.length < 2) {
    return 0
  }

  return Math.max(1, (last.at - first.at) / 1000)
}

export function requestsPerSecond(traffic: Traffic): number | null {
  const span = spanSeconds(traffic)

  return span === 0 ? null : traffic.requests.length / span
}

export function statusMix(traffic: Traffic): StatusMix {
  const mix: StatusMix = { ok: 0, redirect: 0, client: 0, server: 0 }

  for (const { status } of traffic.requests) {
    if (status >= 500) {
      mix.server += 1
    } else if (status >= 400) {
      mix.client += 1
    } else if (status >= 300) {
      mix.redirect += 1
    } else {
      mix.ok += 1
    }
  }

  return mix
}

/** Nearest-rank, which is what a person reading "p95" expects: a latency that actually happened. */
function nearestRank(sorted: readonly number[], fraction: number): number | null {
  if (sorted.length === 0) {
    return null
  }

  const index = Math.ceil(fraction * sorted.length) - 1

  return sorted[Math.max(0, Math.min(sorted.length - 1, index))] ?? null
}

export const percentile = (traffic: Traffic, fraction: number): number | null =>
  nearestRank(
    traffic.requests.map((request) => request.ms).sort((a, b) => a - b),
    fraction,
  )

/** The requests split into evenly spaced slices of the span they cover, for a sparkline. */
function buckets(traffic: Traffic, count: number): Request[][] {
  const slices: Request[][] = Array.from({ length: count }, () => [])
  const first = traffic.requests[0]
  const span = spanSeconds(traffic) * 1000

  if (first === undefined || span === 0) {
    return slices
  }

  for (const request of traffic.requests) {
    const index = Math.floor(((request.at - first.at) / span) * count)

    slices[Math.max(0, Math.min(count - 1, index))]?.push(request)
  }

  return slices
}

export function rateHistory(traffic: Traffic, count: number): number[] {
  const seconds = Math.max(1, spanSeconds(traffic) / count)

  return buckets(traffic, count).map((slice) => slice.length / seconds)
}

/** Null for a slice with no requests in it, so the sparkline shows a gap rather than a zero. */
export const latencyHistory = (traffic: Traffic, count: number): (number | null)[] =>
  buckets(traffic, count).map((slice) =>
    slice.length === 0 ? null : slice.reduce((sum, request) => sum + request.ms, 0) / slice.length,
  )

/** By method and path, the query string dropped so one endpoint is one row. */
function byPath(traffic: Traffic): PathStats[] {
  const grouped = new Map<string, number[]>()

  for (const request of traffic.requests) {
    const key = `${request.method} ${request.path.split('?')[0] ?? request.path}`.trim()

    grouped.set(key, [...(grouped.get(key) ?? []), request.ms])
  }

  return [...grouped].map(([path, durations]) => ({
    path,
    count: durations.length,
    p95:
      nearestRank(
        durations.sort((a, b) => a - b),
        0.95,
      ) ?? 0,
  }))
}

export const busiestPaths = (traffic: Traffic, limit: number): PathStats[] =>
  byPath(traffic)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)

export const slowestPaths = (traffic: Traffic, limit: number): PathStats[] =>
  byPath(traffic)
    .sort((a, b) => b.p95 - a.p95)
    .slice(0, limit)
