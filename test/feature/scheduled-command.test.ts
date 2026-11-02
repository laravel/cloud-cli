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

const SCHEDULED = res(
  'scheduled_commands',
  'schcmd-1',
  {
    name: 'Prune stale models',
    command: 'php artisan model:prune',
    schedule: '0 0 * * *',
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { instance: rel('instances', 'inst-1') },
)

// Writes take no `include`, so the API answers without the relationship.
const WRITTEN = (attributes: Record<string, unknown> = {}) =>
  res('scheduled_commands', 'schcmd-1', { ...SCHEDULED.attributes, ...attributes })

const READ = {
  'GET /applications': many([application()], [organization()]),
  'GET /applications/{application}': one(application(), [organization()]),
  'GET /applications/{application}/environments': many([environment()], [application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
  'GET /environments/{environment}/instances': many([INSTANCE], [environment()]),
  'GET /instances/{instance}': one(INSTANCE, [environment()]),
  'GET /instances/{instance}/scheduled-commands': many([SCHEDULED], [INSTANCE]),
  'GET /scheduled-commands/{scheduledCommand}': one(SCHEDULED, [INSTANCE]),
}

const PUBLISHED = {
  id: 'schcmd-1',
  command: 'php artisan model:prune',
  schedule: '0 0 * * *',
  name: 'Prune stale models',
  createdAt: '2026-01-02T03:04:05.000000Z',
  instanceId: 'inst-1',
}

describe('scheduled-command:list', () => {
  it('lists the instance’s scheduled commands with their instance', async () => {
    const run = await runCloud(['scheduled-command:list', 'inst-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toEqual([PUBLISHED])
    expect(run.to('GET /instances/{instance}/scheduled-commands')[0]?.query.get('include')).toBe(
      'instance',
    )
  })
})

describe('scheduled-command:get', () => {
  it('fetches by id with the instance the model reads', async () => {
    const run = await runCloud(['scheduled-command:get', 'schcmd-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toEqual(PUBLISHED)
    expect(run.to('GET /scheduled-commands/{scheduledCommand}')[0]?.query.get('include')).toBe(
      'instance',
    )
  })
})

describe('scheduled-command:create', () => {
  it('sends the command, schedule and name', async () => {
    const run = await runCloud(
      [
        'scheduled-command:create',
        'inst-1',
        '--command=php artisan model:prune',
        '--schedule=0 0 * * *',
        '--name=Prune stale models',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /instances/{instance}/scheduled-commands': one(WRITTEN()),
      },
    )

    succeeded(run)
    expect(run.to('POST /instances/{instance}/scheduled-commands')[0]?.body).toEqual({
      command: 'php artisan model:prune',
      schedule: '0 0 * * *',
      name: 'Prune stale models',
    })
    expect(run.to('POST /instances/{instance}/scheduled-commands')[0]?.path).toBe(
      '/instances/inst-1/scheduled-commands',
    )
    expect(run.payload).toEqual(PUBLISHED)
  })

  it('leaves the name out when none is given', async () => {
    const run = await runCloud(
      [
        'scheduled-command:create',
        'inst-1',
        '--command=php artisan model:prune',
        '--schedule=@daily',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /instances/{instance}/scheduled-commands': one(
          WRITTEN({ name: null, schedule: '@daily' }),
        ),
      },
    )

    succeeded(run)
    expect(run.to('POST /instances/{instance}/scheduled-commands')[0]?.body).toEqual({
      command: 'php artisan model:prune',
      schedule: '@daily',
    })
  })

  it('needs a schedule when nobody can be asked', async () => {
    const run = await runCloud(
      ['scheduled-command:create', 'inst-1', '--command=php artisan model:prune'],
      { ...ORGANIZATION, ...READ },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /instances/{instance}/scheduled-commands')).toHaveLength(0)
  })
})

describe('scheduled-command:update', () => {
  it('sends only what the flags named', async () => {
    const run = await runCloud(
      ['scheduled-command:update', 'schcmd-1', '--schedule=*/15 * * * *', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /scheduled-commands/{scheduledCommand}': one(WRITTEN({ schedule: '*/15 * * * *' })),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /scheduled-commands/{scheduledCommand}')[0]?.body).toEqual({
      schedule: '*/15 * * * *',
    })
    expect(run.payload).toEqual({ ...PUBLISHED, schedule: '*/15 * * * *' })
  })

  it('clears the name with an empty one', async () => {
    const run = await runCloud(['scheduled-command:update', 'schcmd-1', '--name=', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /scheduled-commands/{scheduledCommand}': one(WRITTEN({ name: null })),
    })

    succeeded(run)
    expect(run.to('PATCH /scheduled-commands/{scheduledCommand}')[0]?.body).toEqual({ name: '' })
  })
})

describe('scheduled-command:delete', () => {
  it('deletes the resolved scheduled command', async () => {
    const run = await runCloud(['scheduled-command:delete', 'schcmd-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /scheduled-commands/{scheduledCommand}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /scheduled-commands/{scheduledCommand}')[0]?.path).toBe(
      '/scheduled-commands/schcmd-1',
    )
  })
})
