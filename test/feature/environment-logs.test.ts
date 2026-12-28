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
import { runCloud, succeeded } from '../helpers/run-cloud.js'
import type { RecordedRequest } from '../helpers/stub-api.js'

/** The logs endpoint is the one that is not JSON:API: a flat `data` array and a `meta.cursor`. */
const log = (message: string, extra: Record<string, unknown> = {}) => ({
  message,
  level: 'info',
  type: 'application',
  logged_at: '2026-01-02T03:04:05.000000Z',
  data: { channel: 'production', context: null, extra: null },
  ...extra,
})

const ACCESS = log('', {
  type: 'access',
  data: { status: 200, method: 'GET', path: '/checkout', duration_ms: 12 },
})

const APPLICATION = res('applications', 'app-1', application().attributes, {
  organization: rel('organizations', 'org-1'),
  environments: rels('environments', ['env-1']),
  defaultEnvironment: rel('environments', 'env-1'),
})

const READ = {
  ...ORGANIZATION,
  'GET /applications': many([APPLICATION], [organization(), environment()]),
  'GET /applications/{application}': one(APPLICATION, [organization(), environment()]),
  'GET /environments/{environment}': one(environment(), [APPLICATION]),
}

const page = (entries: unknown[], cursor = 'cursor-1') => ({ data: entries, meta: { cursor } })

const LOGS = ['environment:logs', 'app-1', 'production']

describe('environment:logs --no-interaction', () => {
  it('emits the logs with the keys the contract advertises', async () => {
    const run = await runCloud(LOGS, {
      ...READ,
      'GET /environments/{environment}/logs': page([log('User logged in'), ACCESS]),
    })

    succeeded(run)
    expect(run.json).toEqual([
      {
        logs: [
          {
            message: 'User logged in',
            level: 'info',
            type: 'application',
            loggedAt: '2026-01-02T03:04:05.000000Z',
            data: { channel: 'production', context: null, extra: null },
          },
          expect.objectContaining({ type: 'access', message: '' }),
        ],
        cursor: 'cursor-1',
      },
    ])
  })

  it('keeps the error type rather than reading it as an application log', async () => {
    const error = log('Undefined variable $order', {
      level: 'error',
      type: 'error',
      data: {
        file: '/var/www/html/app/Http/Controllers/CheckoutController.php:42',
        trace: [],
        channel: 'production',
        context: { user_id: 7 },
        extra: null,
      },
    })

    const run = await runCloud(LOGS, {
      ...READ,
      'GET /environments/{environment}/logs': page([error]),
    })

    succeeded(run)
    expect(run.json).toEqual([
      {
        logs: [
          expect.objectContaining({
            type: 'error',
            data: expect.objectContaining({ channel: 'production', context: { user_id: 7 } }),
          }),
        ],
        cursor: 'cursor-1',
      },
    ])
  })

  it('defaults to the last day, and takes a relative --from', async () => {
    const run = await runCloud([...LOGS, '--from=2h'], {
      ...READ,
      'GET /environments/{environment}/logs': page([log('Anything')]),
    })

    succeeded(run)

    const sent = run.to('GET /environments/{environment}/logs')[0]?.query
    const from = Date.parse(sent?.get('from') ?? '')
    const to = Date.parse(sent?.get('to') ?? '')

    expect(Number.isNaN(from)).toBe(false)
    expect(Math.round((to - from) / 3_600_000)).toBe(2)
  })

  it('refuses a window it cannot read rather than guessing at one', async () => {
    // Nothing in JS parses `2 hours ago` or `last tuesday`, and resolving those to whatever
    // `new Date()` makes of them would be worse than saying so.
    const run = await runCloud([...LOGS, '--from=last tuesday'], READ)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('30m')
    expect(run.to('GET /environments/{environment}/logs')).toHaveLength(0)
  })

  it('takes the last --tail entries', async () => {
    const run = await runCloud([...LOGS, '--tail=2'], {
      ...READ,
      'GET /environments/{environment}/logs': page([log('one'), log('two'), log('three')]),
    })

    succeeded(run)
    expect(
      (run.json[0] as { logs: { message: string }[] }).logs.map((entry) => entry.message),
    ).toEqual(['two', 'three'])
  })

  it('walks back through pages for a --tail longer than one, and hands back no cursor', async () => {
    // The API sends the newest page first and the cursor reaches back; each page is oldest first.
    const run = await runCloud([...LOGS, '--tail=3'], {
      ...READ,
      'GET /environments/{environment}/logs': (request: RecordedRequest) =>
        request.query.get('cursor') === 'older'
          ? page([log('one'), log('two')], '')
          : page([log('three'), log('four')], 'older'),
    })

    succeeded(run)
    expect(
      run.to('GET /environments/{environment}/logs').map((r) => r.query.get('cursor')),
    ).toEqual([null, 'older'])
    expect(run.json).toEqual([
      {
        logs: ['two', 'three', 'four'].map((message) => expect.objectContaining({ message })),
        cursor: null,
      },
    ])
  })

  it('keeps the shape and exits 0 for an empty window', async () => {
    // A quiet window is not a failed command, so a JSON run exits 0; only a person sees the
    // non-zero code. The API marks the last page with an empty cursor, which is no cursor at all.
    const run = await runCloud(LOGS, {
      ...READ,
      'GET /environments/{environment}/logs': page([], ''),
    })

    expect(run.exitCode).toBe(0)
    expect(run.json).toEqual([{ logs: [], cursor: null }])
  })

  it('fetches the page a --cursor points at', async () => {
    const run = await runCloud([...LOGS, '--cursor=cursor-1'], {
      ...READ,
      'GET /environments/{environment}/logs': page([log('older')], 'cursor-2'),
    })

    succeeded(run)
    expect(run.to('GET /environments/{environment}/logs')[0]?.query.get('cursor')).toBe('cursor-1')
    expect(run.json).toEqual([
      { logs: [expect.objectContaining({ message: 'older' })], cursor: 'cursor-2' },
    ])
  })

  it('reaches into the logs with --fields', async () => {
    const run = await runCloud([...LOGS, '--fields=logs.message,cursor'], {
      ...READ,
      'GET /environments/{environment}/logs': page([log('User logged in')]),
    })

    succeeded(run)
    expect(run.json).toEqual([{ logs: [{ message: 'User logged in' }], cursor: 'cursor-1' }])
  })
})

describe('environment:logs filters', () => {
  it('sends only the window when nothing narrows it', async () => {
    const run = await runCloud(LOGS, {
      ...READ,
      'GET /environments/{environment}/logs': page([log('Anything')]),
    })

    succeeded(run)
    expect([...(run.to('GET /environments/{environment}/logs')[0]?.query.keys() ?? [])]).toEqual([
      'from',
      'to',
    ])
  })

  it('sends every filter it was given', async () => {
    const run = await runCloud(
      [
        ...LOGS,
        '--type=access',
        '--query=GET /health',
        '--case-sensitive',
        '--whole-word',
        '--instance=inst-1',
        '--instance=inst-2',
      ],
      { ...READ, 'GET /environments/{environment}/logs': page([ACCESS]) },
    )

    succeeded(run)

    const sent = run.to('GET /environments/{environment}/logs')[0]?.query

    expect(sent?.get('type')).toBe('access')
    expect(sent?.get('query')).toBe('GET /health')
    expect(sent?.get('case_sensitive')).toBe('true')
    expect(sent?.get('whole_word')).toBe('true')
    expect(sent?.getAll('instances[]')).toEqual(['inst-1', 'inst-2'])
  })

  it('refuses a type it does not know before asking', async () => {
    const run = await runCloud([...LOGS, '--type=exception'], {
      ...READ,
      'GET /environments/{environment}/logs': page([log('Anything')]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('exception')
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.requests).toHaveLength(0)
  })
})
