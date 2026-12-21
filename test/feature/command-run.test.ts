import { describe, expect, it } from 'vite-plus/test'
import { application, environment, many, one, ORGANIZATION, rel, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const command = (status: string, extra: Record<string, unknown> = {}) =>
  res(
    'codeExecutions',
    'comm-1',
    {
      command: 'php artisan migrate --force',
      status,
      output: null,
      exit_code: null,
      failure_reason: null,
      started_at: '2026-01-02T03:04:00.000000Z',
      finished_at:
        status.startsWith('command.') && !status.endsWith('running')
          ? '2026-01-02T03:04:09.000000Z'
          : null,
      ...extra,
    },
    { environment: rel('environments', 'env-1') },
  )

const READ = {
  ...ORGANIZATION,
  'GET /applications': many([application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
}

const RUN = ['command:run', 'env-1', '--cmd=php artisan migrate --force']

describe('command:run --no-interaction', () => {
  it('sends what --cmd carried and reports the command it watched', async () => {
    const run = await runCloud(RUN, {
      ...READ,
      'POST /environments/{environment}/commands': one(command('command.created')),
      'GET /commands/{command}': one(
        command('command.success', { output: 'Nothing to migrate.', exit_code: 0 }),
      ),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/commands')[0]?.body).toEqual({
      command: 'php artisan migrate --force',
    })

    // A line for the transition, then the command itself — the `--json` contract's `code` key
    // carrying what the wire calls `command`.
    expect(run.json).toEqual([
      { command_id: 'comm-1', status: 'command.success', message: 'Success' },
      expect.objectContaining({
        id: 'comm-1',
        code: 'php artisan migrate --force',
        status: 'command.success',
        exitCode: 0,
        output: 'Nothing to migrate.',
      }),
    ])
  }, 20_000)

  it('prints one line per status change while it waits, not one per poll', async () => {
    const running = command('command.running')
    const done = command('command.success', { output: 'Done.', exit_code: 0 })
    let polls = 0

    const run = await runCloud(RUN, {
      ...READ,
      'POST /environments/{environment}/commands': one(command('command.created')),
      'GET /commands/{command}': () => one(polls++ === 0 ? running : done),
    })

    succeeded(run)
    expect(run.to('GET /commands/{command}')).toHaveLength(2)
    expect(run.json).toEqual([
      { command_id: 'comm-1', status: 'command.running', message: 'Running' },
      { command_id: 'comm-1', status: 'command.success', message: 'Success' },
      expect.objectContaining({ id: 'comm-1', status: 'command.success', exitCode: 0 }),
    ])
  }, 20_000)

  it('exits non-zero when the command itself failed', async () => {
    // The run succeeded and what it ran did not, which are different things: the payload is still
    // the command, and the exit code is its outcome.
    const run = await runCloud(RUN, {
      ...READ,
      'POST /environments/{environment}/commands': one(command('command.created')),
      'GET /commands/{command}': one(
        command('command.failure', {
          exit_code: 1,
          failure_reason: 'Migration failed',
          created_at: '2026-01-02T03:03:58.000000Z',
        }),
      ),
    })

    expect(run.exitCode).toBe(1)
    expect(run.json.at(-1)).toMatchObject({
      status: 'command.failure',
      exitCode: 1,
      failureReason: 'Migration failed',
      startedAt: '2026-01-02T03:04:00.000000Z',
      finishedAt: '2026-01-02T03:04:09.000000Z',
      createdAt: '2026-01-02T03:03:58.000000Z',
    })
  }, 20_000)

  it('starts and stops with --no-monitor, without asking how it went', async () => {
    const run = await runCloud([...RUN, '--no-monitor'], {
      ...READ,
      'POST /environments/{environment}/commands': one(command('command.created')),
    })

    succeeded(run)
    expect(run.to('GET /commands/{command}')).toHaveLength(0)
    expect(run.json).toEqual([expect.objectContaining({ id: 'comm-1', status: 'command.created' })])
  })

  it('refuses to run with no command to run', async () => {
    const run = await runCloud(['command:run', 'env-1'], READ)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /environments/{environment}/commands')).toHaveLength(0)
  })
})
