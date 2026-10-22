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
      [
        {
          message: 'User logged in',
          level: 'info',
          type: 'application',
          loggedAt: '2026-01-02T03:04:05.000000Z',
          data: { channel: 'production', context: null, extra: null },
        },
        expect.objectContaining({ type: 'access', message: '' }),
      ],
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
    expect((run.json[0] as { message: string }[]).map((entry) => entry.message)).toEqual([
      'two',
      'three',
    ])
  })

  it('keeps the shape and exit code a script already sees for an empty window', async () => {
    // Two quirks kept on purpose. The payload is `{"logs": []}` where a window with something in
    // it is a bare array — inconsistent, and what a script reading this command already sees.
    // And the exit code is 0: the JSON is emitted and the process ends before the failure branch
    // is reached, so only a human ever sees the non-zero one. `skills:install` has the same shape
    // for the same reason, and here the accident is the better behavior — a quiet window is not a
    // failed command.
    const run = await runCloud(LOGS, {
      ...READ,
      'GET /environments/{environment}/logs': page([]),
    })

    expect(run.exitCode).toBe(0)
    expect(run.json).toEqual([{ logs: [] }])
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
    expect(run.requests).toHaveLength(0)
  })
})
