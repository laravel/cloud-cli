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

const QUEUE = res(
  'instances',
  'inst-3',
  {
    ...INSTANCE.attributes,
    name: 'orders',
    type: 'managed_queue',
    size: 'mq.flex.256mb',
    visibility_timeout: 60,
    shutdown_timeout: 90,
  },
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

  it('masks the nested environment’s variables unless asked to show them', async () => {
    const routes = {
      ...ORGANIZATION,
      ...READ,
      'GET /instances/{instance}': one(INSTANCE, [
        environment({ environment_variables: [{ key: 'APP_KEY', value: 'base64:secret' }] }),
      ]),
    }

    const masked = await runCloud(['instance:get', 'inst-1'], routes)
    const shown = await runCloud(['instance:get', 'inst-1', '--show-sensitive'], routes)

    succeeded(masked)
    succeeded(shown)
    expect(masked.payload).toMatchObject({
      environment: { environmentVariables: [{ key: 'APP_KEY', value: '*****' }] },
    })
    expect(shown.payload).toMatchObject({
      environment: { environmentVariables: [{ key: 'APP_KEY', value: 'base64:secret' }] },
    })
  })

  it('publishes Octane and Inertia SSR from the instance, and a queue’s type', async () => {
    const octane = res(
      'instances',
      'inst-1',
      { ...INSTANCE.attributes, uses_octane: true, uses_inertia_ssr: false, queue_type: null },
      { environment: rel('environments', 'env-1') },
    )
    const fifo = res(
      'instances',
      'inst-3',
      { ...QUEUE.attributes, uses_octane: null, uses_inertia_ssr: null, queue_type: 'fifo' },
      { environment: rel('environments', 'env-1') },
    )

    const app = await runCloud(['instance:get', 'inst-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /instances/{instance}': one(octane, [environment()]),
    })
    const queue = await runCloud(['instance:get', 'inst-3'], {
      ...ORGANIZATION,
      ...READ,
      'GET /instances/{instance}': one(fifo, [environment()]),
    })

    succeeded(app)
    succeeded(queue)
    expect(app.payload).toMatchObject({ usesOctane: true, usesInertiaSsr: false, queueType: null })
    expect(queue.payload).toMatchObject({
      usesOctane: null,
      usesInertiaSsr: null,
      queueType: 'fifo',
    })
  })

  it('publishes scale to zero, the health checks and retirement', async () => {
    const retiring = res(
      'instances',
      'inst-1',
      {
        ...INSTANCE.attributes,
        hibernation_timeout: 10,
        probes: { startup: { path: '/up', tries: 60 } },
        retire_at: '2026-12-01T00:00:00Z',
        retired_at: null,
      },
      { environment: rel('environments', 'env-1') },
    )

    const run = await runCloud(['instance:get', 'inst-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /instances/{instance}': one(retiring, [environment()]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      hibernationTimeout: 10,
      probes: { startup: { path: '/up', tries: 60 } },
      retireAt: '2026-12-01T00:00:00Z',
      retiredAt: null,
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

describe('instance:list filters', () => {
  it('passes its filters to the API', async () => {
    const run = await runCloud(
      [
        'instance:list',
        'env-1',
        '--name=web',
        '--type=app',
        '--size=flex-1gb',
        '--scaling-type=custom',
      ],
      { ...ORGANIZATION, ...READ },
    )

    succeeded(run)

    const query = run.to('GET /environments/{environment}/instances')[0]?.query

    expect(query?.get('filter[name]')).toBe('web')
    expect(query?.get('filter[type]')).toBe('app')
    expect(query?.get('filter[size]')).toBe('flex-1gb')
    expect(query?.get('filter[scaling_type]')).toBe('custom')
  })

  it('refuses a type the API does not have before asking it', async () => {
    const run = await runCloud(['instance:list', 'env-1', '--type=web'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--type')
    expect(run.to('GET /environments/{environment}/instances')).toHaveLength(0)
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

  it('sends the queue timeouts as numbers, which only a managed queue takes', async () => {
    const updated = res(
      'instances',
      'inst-3',
      { ...QUEUE.attributes, visibility_timeout: 180, shutdown_timeout: 120 },
      { environment: rel('environments', 'env-1') },
    )

    // The command re-fetches after the PATCH, so the queue has to change underneath it the way
    // the real one would.
    let patched = false

    const run = await runCloud(
      [
        'instance:update',
        'inst-3',
        '--visibility-timeout=180',
        '--shutdown-timeout=120',
        '--force',
      ],
      {
        ...ORGANIZATION,
        ...SIZES,
        ...READ,
        'GET /instances/{instance}': () => one(patched ? updated : QUEUE, [environment()]),
        'PATCH /instances/{instance}': () => {
          patched = true

          return one(updated, [environment()])
        },
      },
    )

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({
      visibility_timeout: 180,
      shutdown_timeout: 120,
    })
    expect(run.stderr).not.toContain('warning')
  })

  it('says so when the API takes a timeout and answers with the old one', async () => {
    // Without the advanced managed queues entitlement Cloud excludes both fields and answers 200
    // unchanged. Nothing public says who is entitled, so what came back is the only tell.
    const run = await runCloud(['instance:update', 'inst-3', '--shutdown-timeout=120', '--force'], {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'GET /instances/{instance}': one(QUEUE, [environment()]),
      'PATCH /instances/{instance}': one(QUEUE, [environment()]),
    })

    succeeded(run)
    expect(run.stderr).toContain('"warning":true')
    expect(run.stderr).toContain('--shutdown-timeout')
  })

  it('still takes the deprecated --hibernation spelling, and lets the new one win', async () => {
    const routes = {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
    }

    const old = await runCloud(['instance:update', 'inst-1', '--hibernation=15', '--force'], routes)
    const both = await runCloud(
      ['instance:update', 'inst-1', '--hibernation=15', '--scale-to-zero=30', '--force'],
      routes,
    )

    succeeded(old)
    succeeded(both)
    expect(old.to('PATCH /instances/{instance}')[0]?.body).toEqual({ hibernation_timeout: 15 })
    expect(both.to('PATCH /instances/{instance}')[0]?.body).toEqual({ hibernation_timeout: 30 })
  })

  it('takes minutes of quiet beyond an hour, which the API sets no ceiling on', async () => {
    const run = await runCloud(['instance:update', 'inst-1', '--scale-to-zero=90', '--force'], {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
    })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({ hibernation_timeout: 90 })
  })

  it.each([
    ['false', { hibernation_timeout: null }],
    ['no', { hibernation_timeout: null }],
    // A digit is minutes on an app cluster, not a yes: `1` is one minute of quiet.
    ['1', { hibernation_timeout: 1 }],
  ])('reads --scale-to-zero=%s on an app cluster', async (value, body) => {
    const run = await runCloud(
      ['instance:update', 'inst-1', `--scale-to-zero=${value}`, '--force'],
      {
        ...ORGANIZATION,
        ...SIZES,
        ...READ,
        'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual(body)
  })

  it.each(['true', '0', '1.5'])(
    'refuses --scale-to-zero=%s on an app cluster, which takes minutes, before sending',
    async (value) => {
      const run = await runCloud(
        ['instance:update', 'inst-1', `--scale-to-zero=${value}`, '--force'],
        {
          ...ORGANIZATION,
          ...SIZES,
          ...READ,
          'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
        },
      )

      expect(run.exitCode).not.toBe(0)
      expect(run.error?.message).toContain('takes a whole number of minutes')
      expect(run.to('PATCH /instances/{instance}')).toEqual([])
    },
  )

  it('merges a health check into the ones in force, since the API replaces them all', async () => {
    const withProbes = res(
      'instances',
      'inst-1',
      { ...INSTANCE.attributes, probes: { readiness: { path: '/ready' }, liveness: { port: 80 } } },
      { environment: rel('environments', 'env-1') },
    )

    const run = await runCloud(
      [
        'instance:update',
        'inst-1',
        '--startup-probe=path=/up, tries=60 ,interval=5',
        '--liveness-probe=none',
        '--force',
      ],
      {
        ...ORGANIZATION,
        ...SIZES,
        ...READ,
        'GET /instances/{instance}': one(withProbes, [environment()]),
        'PATCH /instances/{instance}': one(withProbes, [environment()]),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({
      probes: { readiness: { path: '/ready' }, startup: { path: '/up', tries: 60, interval: 5 } },
    })
  })

  it('sends null once the last health check is removed', async () => {
    const withProbes = res(
      'instances',
      'inst-1',
      { ...INSTANCE.attributes, probes: { startup: { path: '/up' } } },
      { environment: rel('environments', 'env-1') },
    )

    const routes = {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'GET /instances/{instance}': one(withProbes, [environment()]),
      'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
    }

    const single = await runCloud(
      ['instance:update', 'inst-1', '--startup-probe=none', '--force'],
      routes,
    )
    const all = await runCloud(['instance:update', 'inst-1', '--remove-probes', '--force'], routes)

    succeeded(single)
    succeeded(all)
    expect(single.to('PATCH /instances/{instance}')[0]?.body).toEqual({ probes: null })
    expect(all.to('PATCH /instances/{instance}')[0]?.body).toEqual({ probes: null })
  })

  it.each([
    ['--startup-probe=path', '"path" is not a key=value pair.'],
    ['--startup-probe=host=x', 'unknown key "host"'],
    ['--startup-probe=port=1,port=2', 'port is set more than once.'],
    ['--readiness-probe=port=', 'port needs a value.'],
    ['--readiness-probe=delay=1.5', 'delay must be a whole number.'],
    ['--liveness-probe=port=70000', 'port must be between 1 and 65535.'],
    ['--startup-probe=interval=10,tries=61', 'this one takes 610.'],
    ['--startup-probe=', 'provide comma-separated key=value pairs'],
  ])('refuses %s before sending anything', async (flag, message) => {
    const run = await runCloud(['instance:update', 'inst-1', flag, '--force'], {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain(message)
    expect(run.to('PATCH /instances/{instance}')).toHaveLength(0)
  })

  it('refuses --remove-probes beside a --*-probe', async () => {
    const run = await runCloud(
      ['instance:update', 'inst-1', '--remove-probes', '--startup-probe=path=/up', '--force'],
      { ...ORGANIZATION, ...SIZES, ...READ },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe(
      'Use either --remove-probes or the --*-probe options, not both.',
    )
  })

  it('refuses health checks on an instance that is not an app cluster', async () => {
    const run = await runCloud(
      ['instance:update', 'inst-2', '--startup-probe=path=/up', '--force'],
      {
        ...ORGANIZATION,
        ...SIZES,
        ...READ,
        'GET /instances/{instance}': one(WORKER, [environment()]),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--startup-probe')
    expect(run.to('PATCH /instances/{instance}')).toHaveLength(0)
  })

  it('refuses a queue timeout on an instance that is not a queue', async () => {
    const run = await runCloud(['instance:update', 'inst-1', '--shutdown-timeout=120', '--force'], {
      ...ORGANIZATION,
      ...SIZES,
      ...READ,
      'PATCH /instances/{instance}': one(INSTANCE, [environment()]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--shutdown-timeout')
    expect(run.to('PATCH /instances/{instance}')).toHaveLength(0)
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
  it('leaves replicas out under auto scaling, which Cloud rejects them alongside', async () => {
    const run = await runCloud(
      [
        'instance:create',
        'env-1',
        '--name=worker',
        '--size=flex-1gb',
        '--scaling-type=auto',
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

    const body = run.to('POST /environments/{environment}/instances')[0]?.body

    expect(body).toMatchObject({ scaling_type: 'auto' })
    expect(body).not.toHaveProperty('min_replicas')
    expect(body).not.toHaveProperty('max_replicas')
  })
})
