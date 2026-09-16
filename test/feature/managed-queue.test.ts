import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  rel,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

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

const SIZES = {
  'GET /instances/sizes': {
    data: {
      general: [],
      managed_queue: [
        {
          name: 'mq-pro-256mb',
          label: 'Pro',
          description: '256 MiB',
          cpu_type: 'pro',
          compute_class: 'mq',
          cpu_count: 1,
          memory_mib: 256,
        },
        {
          name: 'mq.flex.256mb',
          label: 'Flex',
          description: '256 MiB',
          cpu_type: 'flex',
          compute_class: 'mq',
          cpu_count: 1,
          memory_mib: 256,
        },
      ],
    },
  },
}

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
        ...SIZES,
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
    })
    expect(body).not.toHaveProperty('polling_interval')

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
        ...SIZES,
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

describe('the queue actions', () => {
  // Only the destructive three confirm, so only they take `--force`.
  const ACTIONS = [
    ['managed-queue:pause', '/instances/{instance}/pause', true],
    ['managed-queue:resume', '/instances/{instance}/resume', false],
    ['managed-queue:purge', '/instances/{instance}/purge', true],
    ['managed-queue:set-default', '/instances/{instance}/default', false],
  ] as const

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
