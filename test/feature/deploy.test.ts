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

const deployment = (status: string, extra: Record<string, unknown> = {}) =>
  res(
    'deployments',
    'depl-1',
    {
      status,
      branch_name: 'main',
      php_major_version: '8.4',
      started_at: '2026-01-02T03:04:00.000000Z',
      finished_at:
        status.endsWith('succeeded') || status.endsWith('failed') || status === 'cancelled'
          ? '2026-01-02T03:06:12.000000Z'
          : null,
      ...extra,
    },
    { environment: rel('environments', 'env-1') },
  )

// The environment resolver reads the application's `environments` relationship before it asks the
// API for anything, so the fixture has to carry it — as the API does, when the include was sent.
const APPLICATION = res('applications', 'app-1', application().attributes, {
  organization: rel('organizations', 'org-1'),
  environments: rels('environments', ['env-1']),
  defaultEnvironment: rel('environments', 'env-1'),
})

// Side-loaded, not just named: the resolver reads the environments themselves off the
// application, so the relationship alone leaves it with nothing to match `production` against.
const READ = {
  'GET /applications': many([APPLICATION], [organization(), environment()]),
  'GET /applications/{application}': one(APPLICATION, [organization(), environment()]),
  'GET /applications/{application}/environments': many([environment()], [APPLICATION]),
  'GET /environments/{environment}': one(environment(), [APPLICATION]),
}

describe('deploy --no-wait', () => {
  it('starts the deployment and stops, without polling', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production', '--no-wait'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
      },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(1)
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(0)
    expect(run.json).toEqual([
      { deployment_id: 'depl-1', status: 'initiated', timestamp: expect.any(Number) },
      { deployment_id: 'depl-1', status: 'pending' },
    ])
  })
})

describe('deploy', () => {
  it('emits a line per status change and a summary at the end', async () => {
    // A deployment is the one command long enough that a script wants to know where it is, so the
    // status goes out as it happens — but once per *change*, not once per poll.
    const statuses = ['build.running', 'deployment.succeeded']
    let poll = 0

    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
        'GET /deployments/{deployment}': () =>
          one(deployment(statuses[Math.min(poll++, statuses.length - 1)] ?? 'pending')),
      },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.json.map((line) => (line as { status: string }).status)).toEqual([
      'initiated',
      'build.running',
      'deployment.succeeded',
      'deployment.succeeded',
    ])
    expect(run.json.at(-1)).toMatchObject({
      message: 'Deployment succeeded!',
      duration: '02:12',
      url: 'https://store-production.laravel.cloud',
    })
  }, 20_000)

  it('exits non-zero with the failure reason when the build fails', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
        'GET /deployments/{deployment}': one(
          deployment('build.failed', { failure_reason: 'npm run build exited 1' }),
        ),
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.json).toContainEqual(
      expect.objectContaining({ status: 'failed', failure_reason: 'npm run build exited 1' }),
    )
  })

  it('stops and fails on the bare failed status', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
        'GET /deployments/{deployment}': one(
          deployment('failed', { failure_reason: 'Out of memory' }),
        ),
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.json).toContainEqual(
      expect.objectContaining({ status: 'failed', failure_reason: 'Out of memory' }),
    )
  }, 20_000)

  it('reports the step that failed, with its whole output', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
        'GET /deployments/{deployment}': one(
          deployment('build.failed', { failure_reason: 'npm run build exited 1' }),
        ),
        'GET /deployments/{deployment}/logs': DEPLOYMENT_LOGS,
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.json).toContainEqual(
      expect.objectContaining({
        status: 'failed',
        failed_step: {
          phase: 'build',
          step: 'php.command',
          description: 'Running build commands',
          output: 'npm ERR! missing script: build',
        },
      }),
    )
  })

  it('still reports the failure when the logs cannot be read', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
        'GET /deployments/{deployment}': one(
          deployment('build.failed', { failure_reason: 'npm run build exited 1' }),
        ),
        'GET /deployments/{deployment}/logs': {
          status: 422,
          body: {
            message:
              'Deployment logs are only available for deployments created within the last year.',
          },
        },
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.json).toContainEqual(
      expect.objectContaining({ failure_reason: 'npm run build exited 1', failed_step: null }),
    )
  })

  it('points at ship when the repository has no application, and does not run it', async () => {
    // Deploying and creating an application are different decisions, and only one of them was
    // asked for. Handing off to `ship` here would mean a CI job that typed `deploy` quietly paying
    // for a database cluster.
    const run = await runCloud(
      ['deploy'],
      { ...ORGANIZATION, 'GET /applications': many([]) },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.json).toContainEqual(
      expect.objectContaining({ status: 'redirect', command: 'ship' }),
    )
    expect(run.to('POST /applications')).toHaveLength(0)
  })
})

describe('deploy --push-env-keys', () => {
  const ENV_FILE = { '.env': 'APP_NAME=Local\nNEW_KEY=new\nSAME_KEY="same"\n' }

  const routes = {
    ...ORGANIZATION,
    ...READ,
    'POST /environments/{environment}/variables': one(environment()),
    'POST /environments/{environment}/deployments': one(deployment('pending')),
  }

  it('sets the named keys, stock ones included, before starting the deployment', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production', '--no-wait', '--push-env-keys=SAME_KEY, APP_NAME'],
      routes,
      { repo: 'laravel/store', files: ENV_FILE },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/variables')[0]?.body).toEqual({
      method: 'set',
      variables: [
        { key: 'SAME_KEY', value: 'same' },
        { key: 'APP_NAME', value: 'Local' },
      ],
    })
    // Set first, so the deployment reads them.
    const sent = run.requests.map((request) => `${request.method} ${request.path}`)

    expect(sent.indexOf('POST /environments/env-1/variables')).toBeGreaterThan(-1)
    expect(sent.indexOf('POST /environments/env-1/variables')).toBeLessThan(
      sent.indexOf('POST /environments/env-1/deployments'),
    )
  })

  it('sets nothing and deploys nothing when a named key is not in the local file', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production', '--no-wait', '--push-env-keys=NEW_KEY,MISSING_KEY'],
      routes,
      { repo: 'laravel/store', files: ENV_FILE },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('MISSING_KEY')
    expect(run.error?.code).toBe('validation_failed')
    expect(run.to('POST /environments/{environment}/variables')).toHaveLength(0)
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(0)
  })

  it('needs the keys named when nobody can pick them', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production', '--no-wait', '--push-env'],
      routes,
      { repo: 'laravel/store', files: ENV_FILE },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.stderr).toContain('--push-env-keys')
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(0)
  })

  it('leaves variables alone without the flag', async () => {
    const run = await runCloud(['deploy', 'app-1', 'production', '--no-wait'], routes, {
      repo: 'laravel/store',
      files: ENV_FILE,
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/variables')).toHaveLength(0)
  })
})

const queued = (status: string, extra: Record<string, unknown> = {}, deploymentId?: string) =>
  res(
    'queuedDeployments',
    'qdepl-1',
    {
      status,
      branch_name: 'main',
      commit_hash: 'abc123',
      commit_message: 'Ship it',
      commit_author: null,
      failure_reason: null,
      created_at: '2026-01-02T03:04:00.000000Z',
      ...extra,
    },
    {
      environment: rel('environments', 'env-1'),
      deployment: deploymentId === undefined ? { data: null } : rel('deployments', deploymentId),
    },
  )

describe('deploy while resources are still provisioning', () => {
  const QUEUED = {
    'POST /environments/{environment}/deployments': {
      status: 202,
      body: one(queued('pending')),
    },
  }

  it('reports the queued deployment and stops under --no-wait', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production', '--no-wait'],
      { ...ORGANIZATION, ...READ, ...QUEUED },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('GET /queued-deployments/{queuedDeployment}')).toHaveLength(0)
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(0)
    expect(run.json).toEqual([
      {
        queued_deployment_id: 'qdepl-1',
        status: 'queued',
        message: "Deployment queued until the environment's resources finish provisioning",
        timestamp: expect.any(Number),
      },
      {
        queued_deployment_id: 'qdepl-1',
        status: 'queued',
        message: "Deployment queued until the environment's resources finish provisioning",
      },
    ])
  })

  it('watches the deployment Cloud starts once the queue lets it go', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        ...QUEUED,
        'GET /queued-deployments/{queuedDeployment}': one(queued('promoted', {}, 'depl-1')),
        'GET /deployments/{deployment}': one(deployment('deployment.succeeded')),
      },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('GET /queued-deployments/{queuedDeployment}')[0]?.query.get('include')).toBe(
      'deployment',
    )
    expect(run.to('GET /deployments/{deployment}')[0]?.path).toBe('/deployments/depl-1')
    expect(run.json.map((line) => (line as { status: string }).status)).toEqual([
      'queued',
      'initiated',
      'deployment.succeeded',
      'deployment.succeeded',
    ])
    expect(run.json[1]).toMatchObject({ deployment_id: 'depl-1' })
  }, 20_000)

  it('fails with the reason when the queued deployment never starts', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        ...QUEUED,
        'GET /queued-deployments/{queuedDeployment}': one(
          queued('failed', { failure_reason: 'The database cluster failed to provision' }),
        ),
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(0)
    expect(run.error).toMatchObject({
      message: 'Could not start the deployment: The database cluster failed to provision.',
    })
  })
})

describe('deploy endings', () => {
  it('fails a deployment someone cancelled, rather than reporting it deployed', async () => {
    const run = await runCloud(
      ['deploy', 'app-1', 'production'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
        'GET /deployments/{deployment}': one(deployment('cancelled'), [environment()]),
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).toBe(1)
    expect(run.json.at(-1)).toMatchObject({ deployment_id: 'depl-1', status: 'cancelled' })
    expect(run.json.at(-1)).not.toHaveProperty('url')
  }, 20_000)
})

describe('deploy <application>', () => {
  it('refuses a name that matches nothing, rather than deploying the only application there is', async () => {
    const run = await runCloud(
      ['deploy', 'no-such-app', 'production', '--no-wait'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/deployments': one(deployment('pending')),
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('resource_not_found')
    expect(run.error?.message).toContain('no-such-app')
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(0)
  }, 20_000)

  it('needs no Git remote when the application is named', async () => {
    const run = await runCloud(['deploy', 'app-1', 'production', '--no-wait'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/deployments': one(deployment('pending')),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(1)
  }, 20_000)
})
