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

const deployment = (id: string, status: string, extra: Record<string, unknown> = {}) =>
  res(
    'deployments',
    id,
    {
      status,
      branch_name: 'main',
      commit_hash: 'abc1234def',
      php_major_version: '8.4',
      started_at: '2026-01-02T03:04:00.000000Z',
      finished_at: '2026-01-02T03:06:12.000000Z',
      is_rollback_target: false,
      ...extra,
    },
    { environment: rel('environments', 'env-1') },
  )

const APPLICATION = res('applications', 'app-1', application().attributes, {
  organization: rel('organizations', 'org-1'),
  environments: rels('environments', ['env-1']),
  defaultEnvironment: rel('environments', 'env-1'),
})

const CURRENT = deployment('depl-bad', 'deployment.succeeded')
const TARGET = deployment('depl-good', 'deployment.succeeded', { is_rollback_target: true })

const ROUTES = {
  ...ORGANIZATION,
  'GET /applications/{application}': one(APPLICATION, [organization(), environment()]),
  'GET /environments/{environment}': one(environment(), [APPLICATION]),
  'GET /environments/{environment}/deployments': many([CURRENT, TARGET], [environment()]),
  'POST /deployments/{deployment}/rollback': one(deployment('depl-new', 'pending')),
  'GET /deployments/{deployment}': one(deployment('depl-new', 'deployment.succeeded')),
}

const ROLLBACK = 'POST /deployments/{deployment}/rollback'

describe('deploy:rollback', () => {
  it('rolls back to the deployment the API offers and waits for it', async () => {
    const run = await runCloud(['deploy:rollback', 'app-1', 'production', '--force'], ROUTES)

    succeeded(run)
    expect(run.to(ROLLBACK)).toMatchObject([{ path: '/deployments/depl-good/rollback' }])
    expect(run.payload).toMatchObject({
      deployment_id: 'depl-new',
      rolled_back_to: 'depl-good',
      status: 'initiated',
    })
    expect(run.json.at(-1)).toMatchObject({
      deployment_id: 'depl-new',
      rolled_back_to: 'depl-good',
      status: 'deployment.succeeded',
      url: 'https://store-production.laravel.cloud',
    })
  }, 20_000)

  it('starts the rollback without polling with --no-wait', async () => {
    const run = await runCloud(
      ['deploy:rollback', 'app-1', 'production', '--no-wait', '--force'],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(0)
    expect(run.json).toEqual([
      { deployment_id: 'depl-new', rolled_back_to: 'depl-good', status: 'pending' },
    ])
  })

  it('rolls back to the deployment --to names', async () => {
    const run = await runCloud(
      ['deploy:rollback', 'app-1', 'production', '--to=depl-named', '--no-wait', '--force'],
      {
        ...ROUTES,
        'GET /deployments/{deployment}': one(deployment('depl-named', 'deployment.succeeded'), [
          environment(),
        ]),
      },
    )

    succeeded(run)
    expect(run.to(ROLLBACK)).toMatchObject([{ path: '/deployments/depl-named/rollback' }])
  })

  it('refuses a --to deployment from another environment', async () => {
    const run = await runCloud(
      ['deploy:rollback', 'app-1', 'production', '--to=depl-staging', '--force'],
      {
        ...ROUTES,
        'GET /deployments/{deployment}': one(
          {
            ...deployment('depl-staging', 'deployment.succeeded', { is_rollback_target: true }),
            relationships: { environment: rel('environments', 'env-2') },
          },
          [{ ...environment(), id: 'env-2' }],
        ),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'resource_not_found' })
    expect(run.to(ROLLBACK)).toHaveLength(0)
  })

  it('names the deployment in the way when the API refuses', async () => {
    const run = await runCloud(['deploy:rollback', 'app-1', 'production', '--force'], {
      ...ROUTES,
      [ROLLBACK]: {
        status: 409,
        body: { message: 'Deployment depl-busy is still in progress.' },
      },
    })

    expect(run.exitCode).toBe(1)
    expect(run.error).toEqual({
      error: true,
      message: 'Deployment depl-busy is still in progress.',
      code: 'command_failed',
    })
  })

  it('says so when there is nothing to roll back to', async () => {
    const run = await runCloud(['deploy:rollback', 'app-1', 'production', '--force'], {
      ...ROUTES,
      'GET /environments/{environment}/deployments': many([CURRENT], [environment()]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'resource_not_found' })
    expect(run.to(ROLLBACK)).toHaveLength(0)
  })

  it('needs --force when nobody can confirm', async () => {
    const run = await runCloud(['deploy:rollback', 'app-1', 'production'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to(ROLLBACK)).toHaveLength(0)
  })

  it('exits non-zero with the failed step when the rollback fails', async () => {
    const run = await runCloud(['deploy:rollback', 'app-1', 'production', '--force'], {
      ...ROUTES,
      'GET /deployments/{deployment}': one(
        deployment('depl-new', 'deployment.failed', { failure_reason: 'Health check failed' }),
      ),
      'GET /deployments/{deployment}/logs': DEPLOYMENT_LOGS,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.json.at(-1)).toMatchObject({
      deployment_id: 'depl-new',
      status: 'failed',
      failure_reason: 'Health check failed',
      failed_step: { step: 'php.command' },
    })
  }, 20_000)

  it('exits non-zero when the rollback is canceled', async () => {
    const run = await runCloud(['deploy:rollback', 'app-1', 'production', '--force'], {
      ...ROUTES,
      'GET /deployments/{deployment}': one(deployment('depl-new', 'cancelled')),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('was canceled')
  }, 20_000)
})

describe('deployment:cancel', () => {
  const CANCEL = 'POST /deployments/{deployment}/cancel'
  const CANCEL_QUEUED = 'POST /queued-deployments/{queuedDeployment}/cancel'
  const CANCEL_ROUTES = {
    ...ORGANIZATION,
    'GET /deployments/{deployment}': one(deployment('depl-1', 'build.running'), [environment()]),
    [CANCEL]: one(deployment('depl-1', 'cancelled')),
    [CANCEL_QUEUED]: one(res('queuedDeployments', 'qdepl-1', { status: 'cancelled' })),
  }

  it('cancels a deployment', async () => {
    const run = await runCloud(['deployment:cancel', 'depl-1', '--force'], CANCEL_ROUTES)

    succeeded(run)
    expect(run.to(CANCEL)[0]?.path).toContain('/deployments/depl-1/cancel')
    expect(run.payload).toEqual({ deployment_id: 'depl-1', status: 'cancelled' })
  })

  it('cancels a queued deployment', async () => {
    const run = await runCloud(['deployment:cancel', 'qdepl-1', '--force'], CANCEL_ROUTES)

    succeeded(run)
    expect(run.to(CANCEL_QUEUED)[0]?.path).toContain('/queued-deployments/qdepl-1/cancel')
    expect(run.to(CANCEL)).toHaveLength(0)
    expect(run.payload).toEqual({ queued_deployment_id: 'qdepl-1', status: 'cancelled' })
  })

  it.each(['depl-1', 'qdepl-1'])('needs --force to cancel %s headlessly', async (id) => {
    const run = await runCloud(['deployment:cancel', id], CANCEL_ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect([...run.to(CANCEL), ...run.to(CANCEL_QUEUED)]).toHaveLength(0)
  })
})
