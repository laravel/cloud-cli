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

const INSTANCE = res(
  'instances',
  'inst-1',
  {
    name: 'web',
    type: 'app',
    size: 'flex-1gb',
    scaling_type: 'custom',
    min_replicas: 1,
    max_replicas: 3,
    uses_scheduler: false,
    sleep_with_app: false,
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { environment: rel('environments', 'env-1') },
)

const WORKER = res(
  'instances',
  'inst-2',
  { ...INSTANCE.attributes, name: 'worker', type: 'service' },
  { environment: rel('environments', 'env-1') },
)

const SIZES = {
  'GET /instances/sizes': {
    data: {
      general: [
        {
          name: 'flex-1gb',
          label: 'Flex',
          description: '1 GiB',
          cpu_type: 'flex',
          compute_class: 'flex',
          cpu_count: 1,
          memory_mib: 1024,
        },
      ],
      managed_queue: [
        {
          name: 'mq.flex.256mb',
          label: 'Flex',
          description: '256 MiB',
          cpu_type: 'flex',
          compute_class: 'mq',
          cpu_count: 1,
          memory_mib: 256,
        },
        {
          name: 'mq-pro-256mb',
          label: 'Pro',
          description: '256 MiB',
          cpu_type: 'pro',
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
  'GET /environments/{environment}/instances': many([INSTANCE, WORKER], [environment()]),
  'GET /instances/{instance}': one(INSTANCE, [environment()]),
}

describe('instance:get and :list', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['instance:get', 'inst-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'inst-1',
      name: 'web',
      type: 'app',
      size: 'flex-1gb',
      minReplicas: 1,
      maxReplicas: 3,
      environmentId: 'env-1',
    })
  })

  it('carries the nested environment when it came from a list, not only from the detail', async () => {
    // The list asked for `include=environment` and then dropped `included` on the way into the
    // model, so anything resolved through the list had a null environment — and `instance:update`
    // reads scale-to-zero off it.
    const run = await runCloud(['instance:list', 'env-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([
      { id: 'inst-1', environment: { id: 'env-1', name: 'production' } },
      { id: 'inst-2', environment: { id: 'env-1' } },
    ])
  })
})

describe('instance:sizes', () => {
  it('keeps the API’s groups, which are what decides a size’s validity', async () => {
    const run = await runCloud(['instance:sizes'], { ...ORGANIZATION, ...SIZES })

    succeeded(run)
    expect(run.payload).toMatchObject({
      categories: {
        general: [{ name: 'flex-1gb' }],
        managed_queue: [{ name: 'mq.flex.256mb' }, { name: 'mq-pro-256mb' }],
      },
    })
  })
})

describe('instance:create', () => {
  it('sends the numbers as numbers, not the strings the flags arrived as', async () => {
    const run = await runCloud(
      [
        'instance:create',
        'env-1',
        '--name=worker',
        '--size=flex-1gb',
        '--scaling-type=custom',
        '--min-replicas=2',
        '--max-replicas=4',
      ],
      {
        ...ORGANIZATION,
        ...SIZES,
        ...READ,
        'POST /environments/{environment}/instances': one(INSTANCE, [environment()]),
      },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/instances')[0]?.body).toMatchObject({
      name: 'worker',
      type: 'service',
      size: 'flex-1gb',
      min_replicas: 2,
      max_replicas: 4,
    })
  })
})

describe('instance:update', () => {
  it('sends min_replicas as a number', async () => {
    // It used to send `"3"`. Nothing but a look at the request body would have found it.
    const run = await runCloud(['instance:update', 'inst-1', '--min-replicas=3', '--force'], {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
    })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({ min_replicas: 3 })
  })

  it('sends scale-to-zero as the field the instance’s own type takes', async () => {
    // One setting to a person, two fields to the API: minutes of quiet on an app cluster,
    // follow-the-app on a worker. The CLI has already resolved the instance, so it knows which.
    const app = await runCloud(['instance:update', 'inst-1', '--scale-to-zero=15', '--force'], {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
    })

    const worker = await runCloud(
      ['instance:update', 'inst-2', '--scale-to-zero=true', '--force'],
      {
        ...ORGANIZATION,
        ...SIZES,
        ...READ,
        'GET /instances/{instance}': one(WORKER, [environment()]),
        'PATCH /instances/{instance}': one(WORKER, [environment()]),
      },
    )

    succeeded(app)
    succeeded(worker)
    expect(app.to('PATCH /instances/{instance}')[0]?.body).toEqual({ hibernation_timeout: 15 })
    expect(worker.to('PATCH /instances/{instance}')[0]?.body).toEqual({ sleep_with_app: true })
  })

  it('refuses a flag the instance’s type does not have, rather than sending it to be dropped', async () => {
    // Cloud runs Octane inside `if ($instance->type === APP)` and unsets it for everyone else:
    // 200, nothing changed, nothing said. A sentence beats a silent no-op.
    const run = await runCloud(['instance:update', 'inst-2', '--uses-octane=true', '--force'], {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'GET /instances/{instance}': one(WORKER, [environment()]),
      'PATCH /instances/{instance}': one(WORKER, [environment()]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--uses-octane')
    expect(run.to('PATCH /instances/{instance}')).toHaveLength(0)
  })
})

describe('instance:delete', () => {
  it('deletes once --force is given', async () => {
    const run = await runCloud(['instance:delete', 'inst-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /instances/{instance}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /instances/{instance}')).toHaveLength(1)
  })
})
