import { describe, expect, it } from 'vite-plus/test'
import {
  busiestPaths,
  percentile,
  rateHistory,
  requestsPerSecond,
  slowestPaths,
  statusMix,
  trafficOf,
} from '../../src/core/traffic.js'
import type { EnvironmentLog } from '../../src/models/types.js'

const at = (second: number): string => new Date(Date.UTC(2026, 8, 23, 12, 0, second)).toISOString()

const access = (second: number, data: Record<string, unknown>): EnvironmentLog => ({
  message: '',
  level: 'info',
  type: 'access',
  loggedAt: at(second),
  data: { method: 'GET', path: '/', status: 200, duration_ms: 10, ...data },
})

const LOGS: EnvironmentLog[] = [
  access(0, { path: '/checkout', duration_ms: 40 }),
  access(2, { path: '/checkout?page=2', duration_ms: 400 }),
  access(4, { path: '/', status: 404, duration_ms: 5 }),
  access(6, { path: '/', status: 500, duration_ms: 900 }),
  access(10, { path: '/', status: 301, duration_ms: 20 }),
  access(8, { path: '/healthz-abc', user_agent: 'kube-probe/1.30', duration_ms: 1 }),
  {
    message: 'Call to a member function format() on null',
    level: 'error',
    type: 'exception',
    loggedAt: at(5),
    data: { class: 'Error' },
  },
  { message: 'User logged in', level: 'info', type: 'application', loggedAt: at(9), data: null },
]

describe('trafficOf', () => {
  it('leaves health checks out unless asked, and counts them either way', () => {
    const without = trafficOf(LOGS, { includeProbes: false, sampled: false })
    const counted = trafficOf(LOGS, { includeProbes: true, sampled: false })

    expect(without.requests).toHaveLength(5)
    expect(without.probes).toBe(1)
    expect(counted.requests).toHaveLength(6)
    expect(counted.probes).toBe(1)
  })

  it('keeps requests oldest first, events newest first, and the newest log of either kind', () => {
    const traffic = trafficOf(LOGS, { includeProbes: false, sampled: false })

    expect(traffic.requests.map((request) => request.at)).toEqual(
      [0, 2, 4, 6, 10].map((second) => Date.parse(at(second))),
    )
    expect(traffic.events.map((event) => event.type)).toEqual(['application', 'exception'])
    expect(traffic.newestAt).toBe(at(10))
  })
})

describe('the figures', () => {
  const traffic = trafficOf(LOGS, { includeProbes: false, sampled: false })

  it('divides by the span the requests cover, not the window asked for', () => {
    expect(requestsPerSecond(traffic)).toBe(5 / 10)
  })

  it('has no rate for fewer than two requests', () => {
    expect(
      requestsPerSecond(trafficOf(LOGS.slice(0, 1), { includeProbes: false, sampled: false })),
    ).toBeNull()
  })

  it('sorts statuses into their classes', () => {
    expect(statusMix(traffic)).toEqual({ ok: 2, redirect: 1, client: 1, server: 1 })
  })

  it('takes percentiles by nearest rank, so each is a latency that happened', () => {
    expect(percentile(traffic, 0.5)).toBe(40)
    expect(percentile(traffic, 0.95)).toBe(900)
  })

  it('groups paths by method and path, the query string dropped', () => {
    expect(busiestPaths(traffic, 1)).toEqual([{ path: 'GET /', count: 3, p95: 900 }])
    expect(slowestPaths(traffic, 5).map((path) => path.path)).toEqual(['GET /', 'GET /checkout'])
    expect(busiestPaths(traffic, 5).find((path) => path.path === 'GET /checkout')?.count).toBe(2)
  })

  it('spreads the requests over evenly spaced slices of their span', () => {
    const history = rateHistory(traffic, 5)

    expect(history).toHaveLength(5)
    expect(history.reduce((sum, perSecond) => sum + perSecond * 2, 0)).toBe(5)
  })
})
