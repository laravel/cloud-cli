import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  rel,
  rels,
  res,
} from '../helpers/fixtures.js'
import type { RecordedRequest } from '../helpers/stub-api.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const APPLICATION = res('applications', 'app-1', application().attributes, {
  organization: rel('organizations', 'org-1'),
  environments: rels('environments', ['env-1']),
  defaultEnvironment: rel('environments', 'env-1'),
})

const INSTANCE = (id: string, attributes: Record<string, unknown>) =>
  res(
    'instances',
    id,
    {
      size: 'flex-1gb',
      scaling_type: 'custom',
      min_replicas: 1,
      max_replicas: 4,
      uses_scheduler: false,
      sleep_with_app: false,
      created_at: '2026-01-02T03:04:05.000000Z',
      ...attributes,
    },
    { environment: rel('environments', 'env-1') },
  )

const DEPLOYMENT = res('deployments', 'depl-1', {
  status: 'deployment.succeeded',
  commit_hash: 'abc1234def',
  commit_message: 'Ship it',
  commit_author: 'joe',
  started_at: '2026-01-02T03:04:05.000000Z',
  finished_at: '2026-01-02T03:07:05.000000Z',
  branch_name: 'main',
  php_major_version: '8.4',
  uses_octane: false,
  uses_hibernation: false,
})

const secondsAgo = (seconds: number): string => new Date(Date.now() - seconds * 1000).toISOString()

const access = (secondsBack: number, data: Record<string, unknown>) => ({
  message: '',
  level: 'info',
  type: 'access',
  logged_at: secondsAgo(secondsBack),
  data: { method: 'GET', path: '/', status: 200, duration_ms: 20, ...data },
})

// Newest first across the pages, as the public route serves them, and each page oldest first
// within itself, as Cloud reverses it. The cursor on the first page leads to the older one.
const NEWER = [
  access(20, { path: '/checkout', duration_ms: 80 }),
  access(10, { path: '/', status: 500, duration_ms: 900 }),
  {
    message: 'Call to a member function format() on null',
    level: 'error',
    type: 'exception',
    logged_at: secondsAgo(5),
    data: { class: 'Error' },
  },
]

const OLDER = [
  access(200, { path: '/' }),
  access(60, { path: '/healthz-abc', user_agent: 'kube-probe/1.30' }),
  access(40, { path: '/' }),
]

const logs = (request: RecordedRequest) =>
  request.query.get('cursor') === 'older'
    ? { data: OLDER, meta: { cursor: null } }
    : { data: NEWER, meta: { cursor: 'older' } }

const METRICS = {
  data: {
    cpu_usage: { labels: ['web'], average: [0.2], data: [{ x: secondsAgo(600), y: [0.2] }] },
    memory_usage: { labels: ['web'], average: [0.5], data: [{ x: secondsAgo(600), y: [0.5] }] },
    http_response_count: { error: true },
    replica_count: {
      labels: ['web', 'worker'],
      average: [2, 1],
      data: [
        { x: secondsAgo(1200), y: [3, 1] },
        { x: secondsAgo(600), y: [2, 1] },
      ],
    },
    web_workers_count: {
      labels: ['Active', 'Idle', 'Limit'],
      average: [3, 5, 8],
      data: [{ x: secondsAgo(600), y: [3, 5, 8] }],
    },
  },
  meta: { period: '6h', available_periods: ['6h', '24h', '3d', '7d', '30d'] },
}

const ROUTES = {
  ...ORGANIZATION,
  'GET /applications': many([APPLICATION], [organization(), environment()]),
  'GET /applications/{application}': one(APPLICATION, [organization(), environment()]),
  'GET /environments/{environment}': one(environment(), [APPLICATION]),
  'GET /environments/{environment}/instances': {
    ...many([
      INSTANCE('inst-1', { name: 'web', type: 'app' }),
      INSTANCE('inst-2', { name: 'jobs', type: 'managed_queue' }),
    ]),
  },
  'GET /environments/{environment}/deployments': many([DEPLOYMENT]),
  'GET /environments/{environment}/metrics': METRICS,
  'GET /environments/{environment}/logs': logs,
  'GET /instances/{instance}/failed-jobs': {
    data: [],
    meta: { current_page: 1, last_page: 3, total: 212 },
  },
  'GET /usage': {
    data: {
      summary: {
        current_spend_cents: 1240,
        bandwidth: { cost_cents: 0, usage_percentage: 12.5, allowance_bytes: 1 },
        credits: { used_cents: 500, total_cents: 2000 },
      },
      resources: {},
      addons: {},
      application_totals: {},
      environment_usage: {},
    },
    meta: { currency: 'USD', period: 0 },
  },
}

const WATCH = ['watchtower', 'app-1', 'production']

describe('watchtower --no-interaction', () => {
  it('takes one look and publishes it, with traffic worked out from the access logs', async () => {
    const run = await runCloud(WATCH, ROUTES)

    succeeded(run)
    expect(run.payload).toMatchObject({
      application: { id: 'app-1' },
      environment: { id: 'env-1', name: 'production', status: 'running' },
      // The request 200 seconds back is outside the window but still on the page it came on:
      // the window is what was asked for, and the page is what the API sent.
      window: { seconds: 120, requests: 4, probes: 1, probesIncluded: false, sampled: false },
      traffic: {
        statusMix: { ok: 3, redirect: 0, client: 0, server: 1 },
        errorRate: 0.25,
        p50: 20,
        p95: 900,
      },
      capacity: {
        replicas: 2,
        maxReplicas: 4,
        activeWorkers: 3,
        workerLimit: 8,
        queues: 1,
        failedJobs: 212,
      },
      deployment: { id: 'depl-1', status: 'deployment.succeeded', commitHash: 'abc1234def' },
      spend: {
        currency: 'USD',
        currentSpendCents: 1240,
        bandwidthPercentage: 12.5,
        creditsRemainingCents: 1500,
      },
      events: [{ type: 'exception', message: 'Call to a member function format() on null' }],
      metricsPeriod: '6h',
    })
  })

  it('walks back one page on the cursor and counts failed jobs off the total, not the pages', async () => {
    const run = await runCloud(WATCH, ROUTES)

    succeeded(run)
    expect(run.to('GET /environments/{environment}/logs')).toHaveLength(2)
    expect(run.to('GET /instances/{instance}/failed-jobs')).toHaveLength(1)
  })

  it('counts health checks as traffic when asked', async () => {
    const run = await runCloud([...WATCH, '--probes'], ROUTES)

    succeeded(run)
    expect(run.payload).toMatchObject({ window: { requests: 5, probes: 1, probesIncluded: true } })
  })

  it('refuses a period it does not know before fetching anything', async () => {
    const run = await runCloud([...WATCH, '--period=1y'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('GET /environments/{environment}/logs')).toHaveLength(0)
  })

  it('fails the look when a source cannot be read, since the payload is the whole of it', async () => {
    const { 'GET /usage': _usage, ...withoutUsage } = ROUTES
    const run = await runCloud(WATCH, withoutUsage)

    expect(run.exitCode).not.toBe(0)
  })
})
