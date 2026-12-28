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
  { name: 'web', type: 'app', size: 'flex-1gb', scaling_type: 'custom' },
  { environment: rel('environments', 'env-1') },
)

/**
 * `config` is a free-form JSON column and Laravel's `integer` rule accepts a numeric string
 * without casting it, so the same worker can hold `3` and `"60"` depending on which client wrote
 * which field. Both are in here on purpose.
 */
const PROCESS = res(
  'backgroundProcesses',
  'process-1',
  {
    type: 'worker',
    command: 'php artisan queue:work',
    processes: 2,
    config: { connection: 'redis', queue: 'default', tries: 3, timeout: '60', force: '1' },
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { instance: rel('instances', 'inst-1') },
)

const READ = {
  'GET /applications': many([application()], [organization()]),
  'GET /applications/{application}': one(application(), [organization()]),
  'GET /applications/{application}/environments': many([environment()], [application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
  'GET /environments/{environment}/instances': many([INSTANCE], [environment()]),
  'GET /instances/{instance}': one(INSTANCE, [environment()]),
  'GET /instances/{instance}/background-processes': many([PROCESS], [INSTANCE]),
  'GET /background-processes/{backgroundProcess}': one(PROCESS, [INSTANCE]),
}

describe('background-process:get', () => {
  it('reads a numeric setting whichever type it was stored as', async () => {
    const run = await runCloud(['background-process:get', 'process-1'], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'process-1',
      type: 'worker',
      command: 'php artisan queue:work',
      processes: 2,
      connection: 'redis',
      queue: 'default',
      tries: 3,
      timeout: 60,
      force: true,
      instanceId: 'inst-1',
    })
  })

  it('reads settings stored as real booleans and numbers, and the scaling strategy', async () => {
    const stored = (config: Record<string, unknown>) =>
      res(
        'backgroundProcesses',
        'process-1',
        {
          ...PROCESS.attributes,
          strategy_type: 'queue_size',
          strategy_threshold: 50,
          config,
        },
        { instance: rel('instances', 'inst-1') },
      )

    const on = await runCloud(['background-process:get', 'process-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /background-processes/{backgroundProcess}': one(
        stored({ force: true, sleep: 3, backoff: 5, rest: 1 }),
        [INSTANCE],
      ),
    })
    const off = await runCloud(['background-process:get', 'process-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /background-processes/{backgroundProcess}': one(stored({ force: 0 }), [INSTANCE]),
    })

    succeeded(on)
    expect(on.payload).toMatchObject({
      force: true,
      sleep: 3,
      backoff: 5,
      rest: 1,
      strategyType: 'queue_size',
      strategyThreshold: 50,
    })
    succeeded(off)
    expect(off.payload).toMatchObject({ force: false })
  })

  it('reads a false setting stored as a string, and a blank number as absent', async () => {
    const stored = res(
      'backgroundProcesses',
      'process-1',
      { ...PROCESS.attributes, config: { force: 'false', tries: '', sleep: ' ' } },
      { instance: rel('instances', 'inst-1') },
    )

    const run = await runCloud(['background-process:get', 'process-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /background-processes/{backgroundProcess}': one(stored, [INSTANCE]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ force: false, tries: null, sleep: null })
  })

  it('asks for the instance the model reads', async () => {
    const run = await runCloud(['background-process:get', 'process-1'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.to('GET /background-processes/{backgroundProcess}')[0]?.query.get('include')).toBe(
      'instance',
    )
  })
})

describe('background-process:create', () => {
  it('sends each setting as the type the API validates it as', async () => {
    const run = await runCloud(
      [
        'background-process:create',
        'inst-1',
        '--type=worker',
        '--connection=redis',
        '--queue=default',
        '--tries=3',
        '--timeout=60',
        '--processes=2',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /instances/{instance}/background-processes': one(PROCESS, [INSTANCE]),
      },
    )

    succeeded(run)

    const body = run.to('POST /instances/{instance}/background-processes')[0]?.body as {
      processes: unknown
      config: Record<string, unknown>
    }

    expect(body.processes).toBe(2)
    expect(body.config).toMatchObject({
      connection: 'redis',
      queue: 'default',
      tries: 3,
      timeout: 60,
      force: false,
    })
    expect(run.to('POST /instances/{instance}/background-processes')[0]?.path).toBe(
      '/instances/inst-1/background-processes',
    )
    expect(run.payload).toMatchObject({ id: 'process-1', type: 'worker' })
  })

  it('sends a custom command with one process and no worker settings', async () => {
    const custom = res(
      'backgroundProcesses',
      'process-2',
      { type: 'custom', command: 'node server.js', processes: 1, config: null },
      { instance: rel('instances', 'inst-1') },
    )

    const run = await runCloud(
      ['background-process:create', 'inst-1', '--type=custom', '--command=node server.js'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /instances/{instance}/background-processes': one(custom, [INSTANCE]),
      },
    )

    succeeded(run)
    expect(run.to('POST /instances/{instance}/background-processes')[0]?.body).toEqual({
      type: 'custom',
      command: 'node server.js',
      processes: 1,
    })
    expect(run.payload).toMatchObject({
      id: 'process-2',
      type: 'custom',
      command: 'node server.js',
    })
  })

  it('refuses a process type it does not know, before creating anything', async () => {
    const run = await runCloud(['background-process:create', 'inst-1', '--type=daemon'], {
      ...ORGANIZATION,
      ...READ,
      'POST /instances/{instance}/background-processes': one(PROCESS, [INSTANCE]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown process type [daemon]')
    expect(run.to('POST /instances/{instance}/background-processes')).toEqual([])
  })
})

describe('background-process:update', () => {
  it('sends only what the flags named', async () => {
    const run = await runCloud(['background-process:update', 'process-1', '--tries=5', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /background-processes/{backgroundProcess}': one(PROCESS, [INSTANCE]),
    })

    succeeded(run)
    expect(run.to('PATCH /background-processes/{backgroundProcess}')[0]?.body).toEqual({
      config: { tries: 5 },
    })
    expect(run.to('PATCH /background-processes/{backgroundProcess}')[0]?.path).toBe(
      '/background-processes/process-1',
    )
    expect(run.payload).toMatchObject({ id: 'process-1', type: 'worker' })
  })
})

describe('background-process:update --type', () => {
  const WORKER = res(
    'backgroundProcesses',
    'process-1',
    {
      type: 'worker',
      command: 'php artisan queue:work',
      processes: 1,
      config: {
        connection: 'database',
        queue: 'default',
        tries: 1,
        backoff: 30,
        sleep: 10,
        rest: 0,
        timeout: 60,
        force: false,
      },
      created_at: '2026-01-02T03:04:05.000000Z',
    },
    { instance: rel('instances', 'inst-1') },
  )

  const CUSTOM = res(
    'backgroundProcesses',
    'process-1',
    { ...WORKER.attributes, type: 'custom', command: 'php artisan reverb:start', config: [] },
    { instance: rel('instances', 'inst-1') },
  )

  const STORED = res(
    'backgroundProcesses',
    'process-1',
    { ...WORKER.attributes, type: 'custom', command: 'php artisan reverb:start' },
    { instance: rel('instances', 'inst-1') },
  )

  const update = async (process: typeof WORKER, flags: string[]) => {
    const run = await runCloud(['background-process:update', 'process-1', ...flags, '--force'], {
      ...ORGANIZATION,
      ...READ,
      'GET /background-processes/{backgroundProcess}': one(process, [INSTANCE]),
      'PATCH /background-processes/{backgroundProcess}': one(process, [INSTANCE]),
    })

    succeeded(run)

    return run.to('PATCH /background-processes/{backgroundProcess}')[0]?.body
  }

  it('turns a worker into a custom process with its command', async () => {
    expect(await update(WORKER, ['--type=custom', '--command=php artisan reverb:start'])).toEqual({
      type: 'custom',
      command: 'php artisan reverb:start',
    })
  })

  it('turns a custom process into a worker with the settings given', async () => {
    expect(await update(CUSTOM, ['--type=worker', '--connection=redis', '--queue=emails'])).toEqual(
      { type: 'worker', config: { connection: 'redis', queue: 'emails' } },
    )
  })

  it('keeps the settings a worker had stored when it turns back into one', async () => {
    expect(await update(STORED, ['--type=worker', '--tries=5'])).toMatchObject({
      type: 'worker',
      config: { connection: 'database', queue: 'default', tries: 5, timeout: 60 },
    })
  })

  it('sends the type alone when nothing else is given', async () => {
    expect(await update(CUSTOM, ['--type=worker'])).toEqual({ type: 'worker' })
  })

  it('leaves the type out when it is not changing', async () => {
    expect(await update(WORKER, ['--type=worker', '--processes=3'])).toEqual({ processes: 3 })
  })

  it('sends a worker switch as a boolean', async () => {
    expect(await update(WORKER, ['--run-in-maintenance=true'])).toEqual({ config: { force: true } })
  })

  it('never sends a command it was not given', async () => {
    expect(await update(CUSTOM, ['--processes=3'])).toEqual({ processes: 3 })
  })

  it('refuses a worker setting on a process that stays custom', async () => {
    const run = await runCloud(
      ['background-process:update', 'process-1', '--connection=redis', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /background-processes/{backgroundProcess}': one(CUSTOM, [INSTANCE]),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--connection')
    expect(run.to('PATCH /background-processes/{backgroundProcess}')).toHaveLength(0)
  })

  it('asks for a command when a worker turns custom without one', async () => {
    const run = await runCloud(
      ['background-process:update', 'process-1', '--type=custom', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /background-processes/{backgroundProcess}': one(WORKER, [INSTANCE]),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--command')
    expect(run.to('PATCH /background-processes/{backgroundProcess}')).toHaveLength(0)
  })
})

describe('background-process:delete', () => {
  it('deletes once --force is given', async () => {
    const run = await runCloud(['background-process:delete', 'process-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /background-processes/{backgroundProcess}': { status: 204 },
    })

    succeeded(run)
    expect(
      run.to('DELETE /background-processes/{backgroundProcess}').map((request) => request.path),
    ).toEqual(['/background-processes/process-1'])
    expect(run.payload).toEqual({ message: 'Background process deleted.' })
  })
})

describe('background-process:list', () => {
  it('lists an instance’s processes', async () => {
    const run = await runCloud(['background-process:list', 'inst-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'process-1', type: 'worker' }])
  })
})
