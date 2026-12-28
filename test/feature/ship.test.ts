import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  DATABASE_PRESETS,
  MANAGED_QUEUE_SIZES,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  REGIONS,
  rel,
  rels,
  res,
  WEBSOCKET_TYPES,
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
  ...DATABASE_PRESETS,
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

/** `/databases/types` with MySQL listed only for the given region. */
const mysqlOnlyIn = (region: string) => ({
  'GET /databases/types': {
    data: TYPES['GET /databases/types'].data.map((type) =>
      type.type === 'laravel_mysql' ? { ...type, regions: [region] } : type,
    ),
  },
})

const SHIP = ['ship', '--name=My Store', '--region=us-east-2', '--source-provider=github']

const composer = (require: Record<string, string>): string => JSON.stringify({ require })

const LARAVEL = { 'composer.json': composer({ 'laravel/framework': '^12.0' }) }

const NEXT = {
  'package.json': JSON.stringify({ dependencies: { next: '15.0.0' } }),
  'package-lock.json': '{}',
}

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

  it('names the application after the repository, in the region already in use, when not told', async () => {
    const elsewhere = res('applications', 'app-2', {
      ...APPLICATION.attributes,
      region: 'eu-west-1',
      repository: { full_name: 'laravel/blog', default_branch: 'main' },
    })

    const run = await runCloud(
      ['ship'],
      { ...ROUTES, 'GET /applications': many([elsewhere], [organization()]) },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toEqual({
      name: 'store',
      repository: 'laravel/store',
      region: 'eu-west-1',
      source_control_provider_type: 'github',
    })
  })

  it('sends the root directory without its trailing slashes', async () => {
    const run = await runCloud([...SHIP, '--root-directory=apps/api//'], ROUTES, {
      repo: 'laravel/store',
    })

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({ root_directory: 'apps/api' })
  })

  it('sends the build command and dedicated cluster', async () => {
    const run = await runCloud(
      [...SHIP, '--build-command=npm run build', '--cluster=cluster-1'],
      ROUTES,
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({
      build_command: 'npm run build',
      cluster_id: 'cluster-1',
    })
  })

  it('sends the entrypoint Cloud cannot detect', async () => {
    const run = await runCloud([...SHIP, '--entrypoint=./cmd/server'], ROUTES, {
      repo: 'laravel/store',
    })

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({
      entrypoint: './cmd/server',
    })
  })

  it('provisions a database for a Laravel app and attaches it', async () => {
    const run = await runCloud(SHIP, ROUTES, { repo: 'laravel/store', files: LARAVEL })

    succeeded(run)

    // MySQL at the Dev preset, which scales to zero, and the newest version, sorted rather than
    // taken on trust from the API's order.
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      name: 'my_store',
      type: 'laravel_mysql',
      version: '8.4',
      region: 'us-east-2',
      config: { size: 'mysql-flex-512mb', suspend_seconds: 300 },
    })

    expect(run.to('POST /databases/clusters/{database}/databases')[0]?.body).toEqual({
      name: 'my_store',
    })

    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      database_schema_id: 'dbs-1',
    })
  })

  it('waits out a database cluster that is still being updated', async () => {
    let patches = 0

    const run = await runCloud(
      SHIP,
      {
        ...ROUTES,
        'PATCH /environments/{environment}': () => {
          patches += 1

          return patches === 1
            ? {
                status: 422,
                body: {
                  message: 'This database cluster is already being updated. Try again shortly.',
                },
              }
            : ROUTES['PATCH /environments/{environment}']
        },
      },
      { repo: 'laravel/store', files: LARAVEL },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')).toHaveLength(2)
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(1)
  })

  // Everything else exists by then, and a second `ship` would create all of it again.
  it('says how to finish by hand when the database cannot be attached', async () => {
    const run = await runCloud(
      SHIP,
      {
        ...ROUTES,
        'PATCH /environments/{environment}': {
          status: 422,
          body: { message: 'The database is in another region.' },
        },
      },
      { repo: 'laravel/store', files: LARAVEL },
    )

    expect(run.exitCode).toBe(5)
    expect(run.to('PATCH /environments/{environment}')).toHaveLength(1)
    expect(run.error).toMatchObject({
      code: 'validation_failed',
      message:
        'Could not attach to environment production: The database is in another region. Everything else was created. Finish with cloud environment:update env-1 --database-id=dbs-1 --force, then cloud deploy app-1 production.',
    })
  })

  it('switches the scheduler on and leaves Octane alone without the package', async () => {
    const run = await runCloud(SHIP, ROUTES, {
      repo: 'laravel/store',
      files: { 'composer.json': composer({ 'laravel/framework': '^12.0' }) },
    })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({
      uses_scheduler: true,
      uses_octane: false,
    })
  })

  it('switches Octane on when a Laravel app requires it', async () => {
    const run = await runCloud(SHIP, ROUTES, {
      repo: 'laravel/store',
      files: {
        'composer.json': composer({ 'laravel/framework': '^12.0', 'laravel/octane': '^2.0' }),
      },
    })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({
      uses_scheduler: true,
      uses_octane: true,
    })
  })

  it('leaves Octane off for Symfony, which Cloud still schedules', async () => {
    const run = await runCloud(SHIP, ROUTES, {
      repo: 'laravel/store',
      files: {
        'composer.json': composer({
          'symfony/framework-bundle': '7.3.*',
          'laravel/octane': '^2.0',
        }),
      },
    })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({
      uses_scheduler: true,
      uses_octane: false,
    })
  })

  it('creates a WebSocket cluster at the smallest tier the plan offers when Reverb is installed', async () => {
    const run = await runCloud(
      SHIP,
      {
        ...ROUTES,
        ...WEBSOCKET_TYPES,
        'POST /websocket-servers': one(
          res('websocketServers', 'ws-1', { name: 'my_store', type: 'reverb' }),
        ),
        'POST /websocket-servers/{websocketServer}/applications': one(
          res('websocketApplications', 'wsa-1', { name: 'my_store' }),
        ),
      },
      {
        repo: 'laravel/store',
        files: {
          'composer.json': composer({ 'laravel/framework': '^12.0', 'laravel/reverb': '^1.0' }),
        },
      },
    )

    succeeded(run)
    expect(run.to('POST /websocket-servers')[0]?.body).toMatchObject({
      type: 'reverb',
      max_connections: 100,
    })
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toMatchObject({
      websocket_application_id: 'wsa-1',
    })
  })

  it('creates no WebSocket cluster for a Pusher SDK, which may be talking to Pusher itself', async () => {
    const run = await runCloud(
      SHIP,
      { ...ROUTES, ...WEBSOCKET_TYPES },
      {
        repo: 'laravel/store',
        files: { Gemfile: "gem 'rails'\ngem 'pusher'\n" },
      },
    )

    succeeded(run)
    expect(run.to('POST /websocket-servers')).toEqual([])
  })

  it('sends no PHP settings for a Node app', async () => {
    const run = await runCloud(SHIP, ROUTES, {
      repo: 'laravel/store',
      files: {
        'package.json': JSON.stringify({ dependencies: { next: '15.0.0' } }),
        'package-lock.json': '{}',
      },
    })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')).toHaveLength(0)
  })

  it('sends no PHP settings when it cannot tell what the project is', async () => {
    const run = await runCloud(SHIP, ROUTES, { repo: 'laravel/store' })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')).toHaveLength(0)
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

    // Sizes differ by region, so the presets are asked for where the cluster will be.
    const [asked] = run.to('GET /databases/presets')

    expect(asked?.query.get('type')).toBe('laravel_mysql')
    expect(asked?.query.get('region')).toBe('us-east-2')
  })

  it('takes the first preset offered when the plan leaves out dev', async () => {
    const run = await runCloud(
      SHIP,
      {
        ...ROUTES,
        'GET /databases/presets': {
          data: [
            {
              key: 'prod',
              label: 'Prod',
              config: { cu_min: 0.25, cu_max: 1, suspend_seconds: 0, retention_days: 7 },
            },
          ],
        },
      },
      { repo: 'laravel/store', files: LARAVEL },
    )

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      config: { cu_max: 1, retention_days: 7 },
    })
  })

  it('refuses a named preset the API does not offer, before creating a cluster', async () => {
    const run = await runCloud([...SHIP, '--database-preset=huge'], ROUTES, {
      repo: 'laravel/store',
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Use one of: dev, prod, scale')
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
  })

  it('defaults to Postgres where MySQL is not offered in the region', async () => {
    const run = await runCloud(
      SHIP,
      { ...ROUTES, ...mysqlOnlyIn('eu-central-1') },
      { repo: 'laravel/store', files: LARAVEL },
    )

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      type: 'neon_serverless_postgres',
      version: '18',
    })
    expect(run.to('GET /databases/presets')[0]?.query.get('type')).toBe('neon_serverless_postgres')
  })

  it('creates no database for another stack unless one is named', async () => {
    const run = await runCloud(SHIP, ROUTES, { repo: 'laravel/store', files: NEXT })

    succeeded(run)
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
    expect(run.to('PATCH /environments/{environment}')).toHaveLength(0)
  })

  it('creates one for another stack when --database names it', async () => {
    const run = await runCloud([...SHIP, '--database=postgres'], ROUTES, {
      repo: 'laravel/store',
      files: NEXT,
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      type: 'neon_serverless_postgres',
    })
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      database_schema_id: 'dbs-1',
    })
  })

  it('takes a named preset as asking for the default database', async () => {
    const run = await runCloud([...SHIP, '--database-preset=prod'], ROUTES, {
      repo: 'laravel/store',
      files: NEXT,
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({ type: 'laravel_mysql' })
  })

  it('creates none for a Laravel app with --database=none', async () => {
    const run = await runCloud([...SHIP, '--database=none'], ROUTES, {
      repo: 'laravel/store',
      files: LARAVEL,
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
  })

  it('keeps a named MySQL even where the region is not listed for it', async () => {
    const run = await runCloud(
      [...SHIP, '--database=mysql'],
      { ...ROUTES, ...mysqlOnlyIn('eu-central-1') },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({ type: 'laravel_mysql' })
  })

  it('follows postgres to the newest version offered, rather than pinning a major', async () => {
    const newer = {
      'GET /databases/types': {
        data: TYPES['GET /databases/types'].data.map((type) =>
          type.type === 'neon_serverless_postgres' ? { ...type, versions: ['18', '19'] } : type,
        ),
      },
    }

    const run = await runCloud(
      [...SHIP, '--database=postgres'],
      { ...ROUTES, ...newer },
      {
        repo: 'laravel/store',
      },
    )

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      type: 'neon_serverless_postgres',
      version: '19',
    })
  })

  it('pins any major a word names, by alias or by type', async () => {
    for (const word of ['postgres17', 'neon_serverless_postgres_17']) {
      const run = await runCloud([...SHIP, `--database=${word}`], ROUTES, { repo: 'laravel/store' })

      succeeded(run)
      expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({ version: '17' })
    }
  })

  it('refuses an unknown --database rather than picking one', async () => {
    const run = await runCloud([...SHIP, '--database=sqlite'], ROUTES, { repo: 'laravel/store' })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('sqlite')
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
    // Before the application, too: a rerun would find it and refuse, leaving it with no database.
    expect(run.to('POST /applications')).toHaveLength(0)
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

  it('ships beside an application for another repository, or another directory of this one', async () => {
    // Only this checkout's own application stops it: same repository, same root directory.
    const elsewhere = res('applications', 'app-2', {
      ...APPLICATION.attributes,
      repository: { full_name: 'laravel/blog', default_branch: 'main' },
    })
    const sibling = res('applications', 'app-3', {
      ...APPLICATION.attributes,
      root_directory: 'apps/admin',
    })

    const run = await runCloud(
      SHIP,
      { ...ROUTES, 'GET /applications': many([elsewhere, sibling], [organization()]) },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('POST /applications')).toHaveLength(1)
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

describe('ship --queue', () => {
  const LARAVEL = { 'composer.json': composer({ 'laravel/framework': '^12.0' }) }

  const QUEUE_ROUTES = {
    ...ROUTES,
    ...MANAGED_QUEUE_SIZES,
    'POST /instances/{instance}/background-processes': one(
      res('backgroundProcesses', 'process-1', { type: 'worker', processes: 1 }),
    ),
    'POST /environments/{environment}/instances': one(
      res('instances', 'inst-2', { name: 'default', type: 'managed_queue' }),
    ),
  }

  it('creates a queue worker on the app cluster', async () => {
    const run = await runCloud([...SHIP, '--queue=worker'], QUEUE_ROUTES, {
      repo: 'laravel/store',
      files: LARAVEL,
    })

    succeeded(run)

    const [worker] = run.to('POST /instances/{instance}/background-processes')

    expect(worker?.path).toBe('/instances/inst-1/background-processes')
    expect(worker?.body).toEqual({
      type: 'worker',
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
    })
    expect(run.json).toContainEqual(expect.objectContaining({ queue: 'worker' }))
  })

  it('switches scale to zero off for a worker or Horizon, which would stop while the app sleeps', async () => {
    for (const queue of ['worker', 'horizon']) {
      const run = await runCloud([...SHIP, `--queue=${queue}`], QUEUE_ROUTES, {
        repo: 'laravel/store',
        files: LARAVEL,
      })

      succeeded(run)
      expect(run.to('PATCH /instances/{instance}')[0]?.body).toEqual({
        uses_scheduler: true,
        uses_octane: false,
        hibernation_timeout: null,
      })
    }
  })

  it('leaves scale to zero on for a managed queue, which runs on its own cluster', async () => {
    const run = await runCloud([...SHIP, '--queue=managed'], QUEUE_ROUTES, {
      repo: 'laravel/store',
      files: LARAVEL,
    })

    succeeded(run)
    expect(run.to('PATCH /instances/{instance}')[0]?.body).not.toHaveProperty('hibernation_timeout')
  })

  it('runs Horizon as a custom process', async () => {
    const run = await runCloud([...SHIP, '--queue=horizon'], QUEUE_ROUTES, {
      repo: 'laravel/store',
      files: LARAVEL,
    })

    succeeded(run)
    expect(run.to('POST /instances/{instance}/background-processes')[0]?.body).toEqual({
      type: 'custom',
      processes: 1,
      command: 'php artisan horizon',
    })
  })

  it('creates a managed queue at the first current-generation size', async () => {
    const run = await runCloud([...SHIP, '--queue=managed'], QUEUE_ROUTES, {
      repo: 'laravel/store',
      files: {
        'composer.json': composer({ 'laravel/framework': '^12.0', 'aws/aws-sdk-php': '^3' }),
      },
    })

    succeeded(run)

    const [queue] = run.to('POST /environments/{environment}/instances')

    expect(queue?.path).toBe('/environments/env-1/instances')
    expect(queue?.body).toEqual({
      name: 'default',
      type: 'managed_queue',
      size: 'mq.flex.256mb',
      scaling_type: 'custom',
      min_replicas: 1,
      max_replicas: 3,
      background_processes: [
        {
          type: 'worker',
          processes: 1,
          config: { connection: 'cloud', queue: 'default', backoff: 0, tries: 1, timeout: 60 },
        },
      ],
    })
    expect(run.to('POST /instances/{instance}/background-processes')).toEqual([])
  })

  it('refuses a queue for an app that is not Laravel, before creating anything', async () => {
    const run = await runCloud([...SHIP, '--queue=worker'], QUEUE_ROUTES, {
      repo: 'laravel/store',
      files: { 'package.json': JSON.stringify({ dependencies: { express: '5' } }) },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('not a Laravel application')
    expect(run.to('POST /applications')).toEqual([])
  })

  it('refuses a queue it does not know, before creating anything', async () => {
    const run = await runCloud([...SHIP, '--queue=sidekiq'], QUEUE_ROUTES, {
      repo: 'laravel/store',
      files: LARAVEL,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /applications')).toEqual([])
  })

  it('creates none without the flag, and suggests one when the app queues jobs', async () => {
    const run = await runCloud(SHIP, QUEUE_ROUTES, {
      repo: 'laravel/store',
      files: {
        ...LARAVEL,
        'app/Jobs/SendInvoice.php': '<?php class SendInvoice implements ShouldQueue {}',
      },
    })

    succeeded(run)
    expect(run.to('POST /instances/{instance}/background-processes')).toEqual([])
    expect(run.to('POST /environments/{environment}/instances')).toEqual([])
    expect(run.json).toContainEqual(
      expect.objectContaining({
        suggestions: [
          expect.stringContaining('cloud background-process:create inst-1 --type=worker'),
        ],
      }),
    )
  })
})

describe('ship --source-provider', () => {
  it('refuses one it does not know, before creating anything', async () => {
    const run = await runCloud(
      ['ship', '--name=My Store', '--region=us-east-2', '--source-provider=svn'],
      ROUTES,
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown source provider [svn]')
    expect(run.to('POST /applications')).toHaveLength(0)
  })

  it('takes GitHub Enterprise, which the API accepts', async () => {
    const run = await runCloud(
      ['ship', '--name=My Store', '--region=us-east-2', '--source-provider=github_enterprise'],
      ROUTES,
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({
      source_control_provider_type: 'github_enterprise',
    })
  })

  // A field of the form, so a rejection of it names the value that was sent, like any other.
  it('is reported with what was sent when the API rejects it', async () => {
    const run = await runCloud(
      SHIP,
      {
        ...ROUTES,
        'POST /applications': {
          status: 422,
          body: {
            message: 'The source control provider type is invalid.',
            errors: { source_control_provider_type: ['is not connected.'] },
          },
        },
      },
      { repo: 'laravel/store' },
    )

    expect(run.exitCode).toBe(5)
    expect(run.error).toMatchObject({
      code: 'validation_failed',
      values: { source_control_provider_type: 'github' },
    })
  })
})
