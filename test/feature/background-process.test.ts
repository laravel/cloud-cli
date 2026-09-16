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
    })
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
    expect(run.to('PATCH /background-processes/{backgroundProcess}')[0]?.body).toMatchObject({
      config: { tries: 5 },
    })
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
    expect(run.to('DELETE /background-processes/{backgroundProcess}')).toHaveLength(1)
  })
})

describe('background-process:list', () => {
  it('lists an instance’s processes', async () => {
    const run = await runCloud(['background-process:list', 'inst-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'process-1', type: 'worker' }])
  })
})
