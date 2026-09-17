import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  REGIONS,
  rel,
  rels,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

/**
 * `ship -n` is the path worth pinning: it decides rather than asks, and what it decides is
 * billable. Every resource it creates is asserted by the body that created it.
 */

const APPLICATION = res(
  'applications',
  'app-1',
  {
    ...application().attributes,
    name: 'My Store',
    repository: { full_name: 'laravel/store', default_branch: 'main' },
  },
  {
    organization: rel('organizations', 'org-1'),
    environments: rels('environments', ['env-1']),
    defaultEnvironment: rel('environments', 'env-1'),
  },
)

const ENVIRONMENT = res('environments', 'env-1', environment().attributes, {
  application: rel('applications', 'app-1'),
  instances: rels('instances', ['inst-1']),
})

const CLUSTER = res('databases', 'db-1', {
  name: 'my_store',
  type: 'neon_serverless_postgres',
  status: 'running',
  region: 'us-east-2',
})

const TYPES = {
  'GET /databases/types': {
    data: [
      {
        type: 'neon_serverless_postgres',
        label: 'Postgres',
        versions: ['17', '18'],
        regions: ['us-east-2'],
        config_schema: [],
      },
      {
        type: 'laravel_mysql',
        label: 'MySQL',
        versions: ['8.0', '8.4'],
        regions: ['us-east-2'],
        config_schema: [],
      },
    ],
  },
}

/** A deployment that is already over, so the watch loop ends on its first poll. */
const DEPLOYMENT = res('deployments', 'depl-1', {
  status: 'deployment.succeeded',
  started_at: '2026-01-02T03:04:00.000000Z',
  finished_at: '2026-01-02T03:05:00.000000Z',
})

const ROUTES = {
  ...ORGANIZATION,
  ...REGIONS,
  ...TYPES,
  'GET /applications': many([], [organization()]),
  'GET /applications/{application}': one(APPLICATION, [organization(), ENVIRONMENT]),
  'POST /applications': one(APPLICATION, [organization()]),
  'GET /environments/{environment}': one(ENVIRONMENT, [APPLICATION]),
  'PATCH /environments/{environment}': one(ENVIRONMENT, [APPLICATION]),
  'PATCH /instances/{instance}': one(res('instances', 'inst-1', { name: 'web', type: 'app' })),
  'POST /databases/clusters': one(CLUSTER),
  'POST /databases/clusters/{database}/databases': one(
    res('databaseSchemas', 'dbs-1', { name: 'my_store' }),
  ),
  'POST /environments/{environment}/deployments': one(DEPLOYMENT),
  'GET /deployments/{deployment}': one(DEPLOYMENT),
}

const SHIP = ['ship', '--name=My Store', '--region=us-east-2', '--source-provider=github']

describe('ship --no-interaction', () => {
  it('creates the application from the repository and the flags', async () => {
    const run = await runCloud(SHIP, ROUTES, { repo: 'laravel/store' })

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toEqual({
      name: 'My Store',
      repository: 'laravel/store',
      region: 'us-east-2',
      source_control_provider_type: 'github',
    })
  })

  it('provisions a database and attaches it, because an application without one is not shipped', async () => {
    const run = await runCloud(SHIP, ROUTES, { repo: 'laravel/store' })

    succeeded(run)

    // Newest version of the type, sorted rather than taken on trust from the API's order.
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      name: 'my_store',
      type: 'neon_serverless_postgres',
      version: '18',
      region: 'us-east-2',
    })

    expect(run.to('POST /databases/clusters/{database}/databases')[0]?.body).toEqual({
      name: 'my_store',
    })

    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      database_schema_id: 'dbs-1',
    })
  })

  it('switches the scheduler on and leaves Octane alone without the package', async () => {
    const run = await runCloud(SHIP, ROUTES, { repo: 'laravel/store' })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({
      uses_scheduler: true,
      uses_octane: false,
    })
  })

  it('takes --database=mysql at the named preset', async () => {
    const run = await runCloud([...SHIP, '--database=mysql', '--database-preset=prod'], ROUTES, {
      repo: 'laravel/store',
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      type: 'laravel_mysql',
      version: '8.4',
      config: { size: 'mysql-flex-2gb', storage: 20, retention_days: 7 },
    })
  })

  it('refuses an unknown --database rather than picking one', async () => {
    const run = await runCloud([...SHIP, '--database=sqlite'], ROUTES, { repo: 'laravel/store' })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('sqlite')
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
  })

  it('stops when the repository already has an application, and names it', async () => {
    // Headless there is nothing to choose between, and shipping a second application for the same
    // checkout is almost never what was meant.
    const run = await runCloud(
      SHIP,
      { ...ROUTES, 'GET /applications': many([APPLICATION], [organization()]) },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('app-1')
    expect(run.to('POST /applications')).toHaveLength(0)
  })

  it('emits what it shipped before handing off to deploy', async () => {
    // Before, not after: `deploy` ends the process on a JSON run, so a summary written afterwards
    // would never be read.
    const run = await runCloud(SHIP, ROUTES, { repo: 'laravel/store' })

    succeeded(run)
    expect(run.json).toContainEqual({
      application_id: 'app-1',
      environment_id: 'env-1',
      url: 'https://store-production.laravel.cloud',
    })
    expect(run.json.at(-1)).toMatchObject({ status: 'deployment.succeeded' })
  })
})
