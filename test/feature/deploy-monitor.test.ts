import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  DEPLOYMENT_LOGS,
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

/**
 * The monitor reports what it watched. Both halves of that are pinned here: a deployment it saw
 * run to the end, and one that was already over before it started.
 */

const deployment = (status: string) =>
  res(
    'deployments',
    'depl-1',
    {
      status,
      branch_name: 'main',
      php_major_version: '8.4',
      commit_message: 'Ship it',
      commit_author: 'joe',
      started_at: '2026-01-02T03:04:00.000000Z',
      finished_at: status.endsWith('succeeded') ? '2026-01-02T03:06:12.000000Z' : null,
    },
    { environment: rel('environments', 'env-1') },
  )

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

describe('deploy:monitor --no-interaction', () => {
  it('emits a line per status change and a summary when the deployment ends', async () => {
    const run = await runCloud(
      ['deploy:monitor', 'app-1', 'production'],
      {
        ...READ,
        'GET /environments/{environment}/deployments': many(
          [deployment('build.running')],
          [environment()],
        ),
        'GET /deployments/{deployment}': one(deployment('deployment.succeeded'), [environment()]),
      },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.json).toEqual([
      {
        deployment_id: 'depl-1',
        status: 'build.running',
        message: 'Build running',
        timestamp: expect.any(Number),
      },
      // The change, then the summary — the same two lines `deploy` ends on, for the same reason:
      // a script reading transitions and a script reading the outcome want different payloads.
      {
        deployment_id: 'depl-1',
        status: 'deployment.succeeded',
        message: 'Deployment succeeded!',
        timestamp: expect.any(Number),
      },
      {
        deployment_id: 'depl-1',
        status: 'deployment.succeeded',
        message: 'Deployment succeeded!',
        duration: '02:12',
      },
    ])

    // The list answers "is anything happening"; once something is, it is followed by id.
    expect(run.to('GET /environments/{environment}/deployments')).toHaveLength(1)
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(1)
  }, 20_000)

  it('prints one line per status change while it waits, not one per poll', async () => {
    let polls = 0

    const run = await runCloud(
      ['deploy:monitor', 'app-1', 'production'],
      {
        ...READ,
        'GET /environments/{environment}/deployments': many(
          [deployment('build.running')],
          [environment()],
        ),
        'GET /deployments/{deployment}': () =>
          one(deployment(polls++ === 0 ? 'build.running' : 'deployment.succeeded'), [
            environment(),
          ]),
      },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(2)
    expect(run.json.map((line) => (line as { status: string }).status)).toEqual([
      'build.running',
      'deployment.succeeded',
      'deployment.succeeded',
    ])
  }, 30_000)

  it('names the failed step in the summary when the deployment fails', async () => {
    const run = await runCloud(
      ['deploy:monitor', 'app-1', 'production'],
      {
        ...READ,
        'GET /environments/{environment}/deployments': many(
          [deployment('build.running')],
          [environment()],
        ),
        'GET /deployments/{deployment}': one(deployment('build.failed'), [environment()]),
        'GET /deployments/{deployment}/logs': DEPLOYMENT_LOGS,
      },
      { repo: 'laravel/store' },
    )

    expect(run.json.at(-1)).toMatchObject({
      status: 'build.failed',
      failed_step: {
        phase: 'build',
        step: 'php.command',
        output: 'npm ERR! missing script: build',
      },
    })
    // A CI job watching a deployment has to fail with it.
    expect(run.exitCode).toBe(1)
  }, 20_000)

  it('fails with a deployment that was cancelled while it watched', async () => {
    const run = await runCloud(
      ['deploy:monitor', 'app-1', 'production'],
      {
        ...READ,
        'GET /environments/{environment}/deployments': many(
          [deployment('build.running')],
          [environment()],
        ),
        'GET /deployments/{deployment}': one(deployment('cancelled'), [environment()]),
      },
      { repo: 'laravel/store' },
    )

    expect(run.json.at(-1)).toMatchObject({ deployment_id: 'depl-1', status: 'cancelled' })
    expect(run.json.at(-1)).not.toHaveProperty('failed_step')
    expect(run.exitCode).toBe(1)
  }, 20_000)

  it('ignores a deployment that was already over before it started watching', async () => {
    // Otherwise a monitor opened on a quiet environment reports yesterday's deployment as though
    // it had just landed.
    const run = await runCloud(
      ['deploy:monitor', 'app-1', 'production', '--timeout=0'],
      {
        ...READ,
        'GET /environments/{environment}/deployments': many(
          [deployment('deployment.succeeded')],
          [environment()],
        ),
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No active deployment found')
    expect(run.json).toEqual([])
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(0)
  })

  it('gives up with nothing to watch rather than waiting for ever', async () => {
    const run = await runCloud(
      ['deploy:monitor', 'app-1', 'production', '--timeout=0'],
      { ...READ, 'GET /environments/{environment}/deployments': many([], [environment()]) },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No active deployment found')

    // It still asked once. A timeout of zero is "do not wait", not "do not look".
    expect(run.to('GET /environments/{environment}/deployments')).toHaveLength(1)
  })

  it('reads --timeout in seconds, so a one-second wait looks again', async () => {
    const run = await runCloud(
      ['deploy:monitor', 'app-1', 'production', '--timeout=1'],
      { ...READ, 'GET /environments/{environment}/deployments': many([], [environment()]) },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('GET /environments/{environment}/deployments')).toHaveLength(2)
  }, 20_000)
})
