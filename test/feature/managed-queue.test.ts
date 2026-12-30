import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  MANAGED_QUEUE_SIZES,
  many,
  one,
  ORGANIZATION,
  organization,
  rel,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded, type CloudRun } from '../helpers/run-cloud.js'

const QUEUE = res(
  'instances',
  'inst-mq1',
  {
    name: 'emails',
    type: 'managed_queue',
    size: 'mq.flex.256mb',
    scaling_type: 'custom',
    min_replicas: 1,
    max_replicas: 3,
    queue_status: 'active',
    paused: false,
    is_default: true,
  },
  { environment: rel('environments', 'env-1') },
)

const READ = {
  'GET /applications': many([application()], [organization()]),
  'GET /applications/{application}': one(application(), [organization()]),
  'GET /applications/{application}/environments': many([environment()], [application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
  'GET /environments/{environment}/instances': many([QUEUE], [environment()]),
  'GET /instances/{instance}': one(QUEUE, [environment()]),
}

const FAILED_JOBS = {
  'GET /instances/{instance}/failed-jobs': {
    data: [
      {
        id: 'job-1',
        type: 'managed_queue_failed_jobs',
        attributes: {
          name: 'App\\Jobs\\SendEmail',
          queue: 'default',
          exception: 'Timed out',
          failed_at: '2026-01-02T03:04:05.000000Z',
        },
      },
    ],
  },
}

describe('managed-queue:create', () => {
  it('sends the body a current-generation queue takes', async () => {
    // The generation decides the body: `polling_interval` is dropped for a current-generation
    // queue, and `min_replicas` is *prohibited* for a previous-generation one.
    const run = await runCloud(
      [
        'managed-queue:create',
        'env-1',
        '--name=emails',
        '--size=mq.flex.256mb',
        '--max-workers=3',
        '--visibility-timeout=60',
        '--shutdown-timeout=90',
      ],
      {
        ...ORGANIZATION,
        ...MANAGED_QUEUE_SIZES,
        ...READ,
        'POST /environments/{environment}/instances': one(QUEUE, [environment()]),
      },
    )

    succeeded(run)

    const body = run.to('POST /environments/{environment}/instances')[0]?.body as Record<
      string,
      unknown
    >

    expect(body).toMatchObject({
      name: 'emails',
      type: 'managed_queue',
      size: 'mq.flex.256mb',
      scaling_type: 'custom',
      min_replicas: 1,
      max_replicas: 3,
      visibility_timeout: 60,
      shutdown_timeout: 90,
    })
    expect(body).not.toHaveProperty('polling_interval')
    // Left out, not false, so a standard queue sends what it always has.
    expect(body).not.toHaveProperty('fifo')

    // The worker's own settings have no flags — `count()` names `--tries`, `--backoff` and
    // `--timeout` and none is registered, in either CLI — so headless they can only be the
    // defaults. Pinned so the defaults do not drift while that is true.
    expect(body.background_processes).toEqual([
      {
        type: 'worker',
        processes: 1,
        config: { connection: 'cloud', queue: 'emails', backoff: 0, tries: 1, timeout: 60 },
      },
    ])
  })

  it('omits min_replicas for a previous-generation size, which the API prohibits', async () => {
    const run = await runCloud(
      [
        'managed-queue:create',
        'env-1',
        '--name=emails',
        '--size=mq-pro-256mb',
        '--max-workers=3',
        '--visibility-timeout=60',
        '--polling-interval=5',
        '--shutdown-timeout=90',
      ],
      {
        ...ORGANIZATION,
        ...MANAGED_QUEUE_SIZES,
        ...READ,
        'POST /environments/{environment}/instances': one(QUEUE, [environment()]),
      },
    )

    succeeded(run)

    const body = run.to('POST /environments/{environment}/instances')[0]?.body as Record<
      string,
      unknown
    >

    expect(body).not.toHaveProperty('min_replicas')
    expect(body).toMatchObject({ polling_interval: 5 })
  })
})

describe('managed-queue:create timeouts', () => {
  // Cloud applies custom timeouts only with the advanced managed queues entitlement and chooses
  // its own otherwise, so a value nobody gave is not sent.
  it('sends neither timeout unless one is given', async () => {
    const run = await runCloud(
      ['managed-queue:create', 'env-1', '--name=emails', '--size=mq.flex.256mb'],
      {
        ...ORGANIZATION,
        ...MANAGED_QUEUE_SIZES,
        ...READ,
        'POST /environments/{environment}/instances': one(QUEUE, [environment()]),
      },
    )

    succeeded(run)

    const body = run.to('POST /environments/{environment}/instances')[0]?.body

    expect(body).not.toHaveProperty('visibility_timeout')
    expect(body).not.toHaveProperty('shutdown_timeout')
  })
})

describe('managed-queue:create --fifo', () => {
  it('asks for a FIFO queue by name alone, leaving Cloud to add the suffix', async () => {
    const fifo = res(
      'instances',
      'inst-mq1',
      { ...QUEUE.attributes, name: 'orders.fifo', queue_type: 'fifo' },
      { environment: rel('environments', 'env-1') },
    )

    const run = await runCloud(
      ['managed-queue:create', 'env-1', '--name=orders', '--size=mq.flex.256mb', '--fifo'],
      {
        ...ORGANIZATION,
        ...MANAGED_QUEUE_SIZES,
        ...READ,
        'POST /environments/{environment}/instances': one(fifo, [environment()]),
      },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/instances')[0]?.body).toMatchObject({
      name: 'orders',
      type: 'managed_queue',
      fifo: true,
    })
    expect(run.payload).toMatchObject({ name: 'orders.fifo', queueType: 'fifo' })
  })
})

describe('the queue actions', () => {
  // Only the destructive three confirm, so only they take `--force`.
  const ACTIONS = [
    ['managed-queue:pause', '/instances/{instance}/pause', true],
    ['managed-queue:resume', '/instances/{instance}/resume', false],
    ['managed-queue:purge', '/instances/{instance}/purge', true],
    ['managed-queue:set-default', '/instances/{instance}/default', false],
  ] as const

  it('asks the API for managed queues only when finding one by name', async () => {
    // A page of app instances would otherwise arrive with no queue in it.
    const run = await runCloud(
      ['managed-queue:resume', 'emails'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /instances/{instance}/resume': one(QUEUE, [environment()]),
      },
      { files: { '.cloud/config.json': JSON.stringify({ environment_id: 'env-1' }) } },
    )

    succeeded(run)
    expect(run.to('GET /environments/{environment}/instances')[0]?.query.get('filter[type]')).toBe(
      'managed_queue',
    )
    expect(run.to('POST /instances/{instance}/resume')[0]?.path).toBe('/instances/inst-mq1/resume')
  })

  for (const [command, route, forced] of ACTIONS) {
    it(`${command} posts to its own endpoint`, async () => {
      const run = await runCloud([command, 'inst-mq1', ...(forced ? ['--force'] : [])], {
        ...ORGANIZATION,
        ...READ,
        [`POST ${route}`]: one(QUEUE, [environment()]),
      })

      succeeded(run)
      expect(run.to(`POST ${route}`)).toHaveLength(1)
    })
  }
})

describe('the failed-job actions', () => {
  it('retries and deletes one job by id', async () => {
    const retry = await runCloud(['managed-queue:retry-failed-job', 'inst-mq1', 'job-1'], {
      ...ORGANIZATION,
      ...READ,
      ...FAILED_JOBS,
      'POST /instances/{instance}/failed-jobs/{jobId}/retry': { status: 204 },
    })

    const remove = await runCloud(
      ['managed-queue:delete-failed-job', 'inst-mq1', 'job-1', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        ...FAILED_JOBS,
        'DELETE /instances/{instance}/failed-jobs/{jobId}': { status: 204 },
      },
    )

    succeeded(retry)
    succeeded(remove)
    expect(retry.to('POST /instances/{instance}/failed-jobs/{jobId}/retry')).toHaveLength(1)
    expect(remove.to('DELETE /instances/{instance}/failed-jobs/{jobId}')).toHaveLength(1)
  })
})

describe('managed-queue:delete-failed-job --failed-before', () => {
  const routes = {
    ...ORGANIZATION,
    ...READ,
    ...FAILED_JOBS,
    'DELETE /instances/{instance}/failed-jobs': { status: 202, body: null },
  }

  it('deletes everything older than a moment in one request', async () => {
    const run = await runCloud(
      [
        'managed-queue:delete-failed-job',
        'inst-mq1',
        '--failed-before=2026-09-01T00:00:00Z',
        '--force',
      ],
      routes,
    )

    succeeded(run)

    const sent = run.to('DELETE /instances/{instance}/failed-jobs')

    expect(sent).toHaveLength(1)
    expect(sent[0]?.query.get('failedBefore')).toBe('2026-09-01T00:00:00.000Z')
    expect(sent[0]?.query.has('jobIds')).toBe(false)
  })

  it('counts a relative moment back from now', async () => {
    const run = await runCloud(
      ['managed-queue:delete-failed-job', 'inst-mq1', '--failed-before=7d', '--force'],
      routes,
    )

    succeeded(run)

    const sent = new Date(
      run.to('DELETE /instances/{instance}/failed-jobs')[0]?.query.get('failedBefore') ?? '',
    )
    const expected = Date.now() - 7 * 86_400_000

    expect(Math.abs(sent.getTime() - expected)).toBeLessThan(60_000)
  })

  it('says the jobs are queued, since Cloud answers before deleting them', async () => {
    const run = await runCloud(
      ['managed-queue:delete-failed-job', 'inst-mq1', '--failed-before=7d', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.payload).toEqual({ message: 'Failed jobs queued for deletion.' })
  })

  it('refuses a job ID and a moment together, before fetching anything', async () => {
    const run = await runCloud(
      ['managed-queue:delete-failed-job', 'inst-mq1', 'job-1', '--failed-before=7d', '--force'],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ message: 'Pass a job ID or --failed-before, not both.' })
    expect(run.to('DELETE /instances/{instance}/failed-jobs')).toHaveLength(0)
  })

  it('refuses a moment it cannot read', async () => {
    const run = await runCloud(
      ['managed-queue:delete-failed-job', 'inst-mq1', '--failed-before=last-tuesday', '--force'],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ message: expect.stringContaining('--failed-before') })
    expect(run.to('DELETE /instances/{instance}/failed-jobs')).toHaveLength(0)
  })
})

describe('managed-queue:failed-jobs', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['managed-queue:failed-jobs', 'inst-mq1'], {
      ...ORGANIZATION,
      ...READ,
      ...FAILED_JOBS,
    })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'job-1', queue: 'default', exception: 'Timed out' }])
  })
})

describe('managed-queue:delete-failed-job with job IDs', () => {
  const routes = {
    ...ORGANIZATION,
    ...READ,
    ...FAILED_JOBS,
    'DELETE /instances/{instance}/failed-jobs': { status: 202, body: null },
    'DELETE /instances/{instance}/failed-jobs/{jobId}': { status: 204 },
  }

  it('sends several jobs in one request, however they were separated', async () => {
    const run = await runCloud(
      [
        'managed-queue:delete-failed-job',
        'inst-mq1',
        'job-1,job-2',
        'job-3',
        'job-2',
        'job-4 job-5',
        'job-6\njob-7',
        '--force',
      ],
      routes,
    )

    succeeded(run)
    expect(run.to('DELETE /instances/{instance}/failed-jobs')).toHaveLength(1)
    expect(run.to('DELETE /instances/{instance}/failed-jobs')[0]?.query.get('jobIds')).toBe(
      'job-1,job-2,job-3,job-4,job-5,job-6,job-7',
    )
    expect(run.to('DELETE /instances/{instance}/failed-jobs/{jobId}')).toHaveLength(0)
    expect(run.payload).toEqual({ message: 'Failed jobs queued for deletion.' })
  })

  it('reads job IDs piped on stdin', async () => {
    const run = await runCloud(['managed-queue:delete-failed-job', 'inst-mq1', '--force'], routes, {
      stdin: 'job-1\njob-2\n',
    })

    succeeded(run)
    expect(run.to('DELETE /instances/{instance}/failed-jobs')[0]?.query.get('jobIds')).toBe(
      'job-1,job-2',
    )
  })

  it('deletes one job on its own route', async () => {
    const run = await runCloud(
      ['managed-queue:delete-failed-job', 'inst-mq1', ' job-1 ,', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.to('DELETE /instances/{instance}/failed-jobs/{jobId}')[0]?.path).toBe(
      '/instances/inst-mq1/failed-jobs/job-1',
    )
    expect(run.payload).toEqual({ message: 'Failed job deleted.' })
  })

  it('asks for job IDs or a moment before fetching anything', async () => {
    const run = await runCloud(['managed-queue:delete-failed-job', 'inst-mq1', '--force'], routes)

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({
      message: 'Provide one or more job IDs, or --failed-before.',
    })
    expect(run.to('GET /instances/{instance}/failed-jobs')).toHaveLength(0)
  })
})

describe('managed-queue:retry-failed-job with job IDs', () => {
  const RETRY = 'POST /instances/{instance}/failed-jobs/{jobId}/retry'

  const routes = {
    ...ORGANIZATION,
    ...READ,
    ...FAILED_JOBS,
    [RETRY]: { status: 202, body: null },
  }

  const retried = (run: CloudRun): string[] =>
    run.to(RETRY).map(({ path }) => path.replace(/^.*failed-jobs\/(.*)\/retry$/, '$1'))

  it('retries each job once, however they were separated', async () => {
    const run = await runCloud(
      [
        'managed-queue:retry-failed-job',
        'inst-mq1',
        'job-1,job-2',
        'job-3',
        'job-2',
        'job-4 job-5',
        'job-6\njob-7',
      ],
      routes,
    )

    succeeded(run)
    expect(run.to(RETRY)[0]?.path).toBe('/instances/inst-mq1/failed-jobs/job-1/retry')
    expect(retried(run)).toEqual(['job-1', 'job-2', 'job-3', 'job-4', 'job-5', 'job-6', 'job-7'])
    expect(run.payload).toEqual({ message: 'Failed jobs queued for retry.' })
  })

  it('reads job IDs piped on stdin', async () => {
    const run = await runCloud(['managed-queue:retry-failed-job', 'inst-mq1'], routes, {
      stdin: 'job-1\njob-2\n',
    })

    succeeded(run)
    expect(retried(run)).toEqual(['job-1', 'job-2'])
  })

  it('says what was queued and what was not tried when a job is refused', async () => {
    const run = await runCloud(
      ['managed-queue:retry-failed-job', 'inst-mq1', 'job-1,job-2,job-3'],
      {
        ...routes,
        'POST /instances/{instance}/failed-jobs/job-2/retry': {
          status: 404,
          body: { message: 'Not found.' },
        },
      },
    )

    expect(run.exitCode).toBe(1)
    expect(run.error).toMatchObject({
      code: 'resource_not_found',
      message:
        'Could not retry failed job job-2: Not found. Queued for retry: job-1. Not tried: job-3.',
    })
    expect(run.payload).toBeUndefined()
    expect(retried(run)).toEqual(['job-1', 'job-2'])
  })

  it.each([
    ['no job IDs', []],
    ['only separators', [',']],
  ])('asks for job IDs before fetching anything, given %s', async (_, args) => {
    const run = await runCloud(['managed-queue:retry-failed-job', 'inst-mq1', ...args], routes)

    expect(run.exitCode).toBe(1)
    expect(run.error).toMatchObject({ message: 'Provide one or more job IDs.' })
    expect(run.to('GET /instances/{instance}/failed-jobs')).toHaveLength(0)
    expect(retried(run)).toEqual([])
  })
})
