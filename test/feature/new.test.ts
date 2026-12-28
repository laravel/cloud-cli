import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { RecordedRequest } from '../helpers/stub-api.js'
import {
  application,
  DATABASE_PRESETS,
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
 * `new` creates billable infrastructure and a GitHub repository, then clones it. The clone is real:
 * git is pointed at a local bare repository standing in for `github.com/user/new-app`, and the
 * GitHub CLI is kept signed out so plain `git clone` is what runs.
 */

const APPLICATION = res(
  'applications',
  'app-1',
  {
    ...application().attributes,
    name: 'new-app',
    slug: 'new-app',
    repository: { full_name: 'user/new-app', default_branch: 'main' },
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

const deployment = (id: string, status: string, failure: string | null = null) =>
  res('deployments', id, {
    status,
    failure_reason: failure,
    started_at: '2026-01-02T03:04:00.000000Z',
    finished_at: '2026-01-02T03:05:00.000000Z',
  })

const FIRST = deployment('depl-1', 'deployment.succeeded')
const SECOND = deployment('depl-2', 'deployment.succeeded')

const queued = (status: string, extra: Record<string, unknown> = {}, deploymentId?: string) =>
  res(
    'queuedDeployments',
    'qdepl-1',
    {
      status,
      branch_name: 'main',
      commit_hash: 'abc123',
      commit_message: 'Initial commit',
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

const ROUTES = {
  ...ORGANIZATION,
  ...REGIONS,
  ...DATABASE_PRESETS,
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
  'GET /applications': many([], [organization()]),
  'POST /applications': one(APPLICATION, [organization()]),
  'GET /applications/{application}': one(APPLICATION, [organization(), ENVIRONMENT]),
  'GET /environments/{environment}': one(ENVIRONMENT, [APPLICATION]),
  'PATCH /environments/{environment}': one(ENVIRONMENT, [APPLICATION]),
  'GET /environments/{environment}/deployments': many([FIRST]),
  'POST /environments/{environment}/deployments': one(SECOND),
  'GET /deployments/{deployment}': (request: RecordedRequest) =>
    one(request.path.endsWith('depl-2') ? SECOND : FIRST),
  'POST /databases/clusters': one(
    res('databases', 'db-1', { name: 'new_app', type: 'neon_serverless_postgres' }),
  ),
  'POST /databases/clusters/{database}/databases': one(
    res('databaseSchemas', 'dbs-1', { name: 'new_app' }),
  ),
}

const DEFAULTS: Record<string, string | undefined> = {
  'starter-kit': 'laravel-react',
  repository: 'user/new-app',
  region: 'us-east-2',
  path: 'new-app',
}

/** `new` with the defaults above, any of them replaced, or dropped with `undefined`. */
const newWith = (flags: Record<string, string | undefined> = {}): string[] => [
  'new',
  ...Object.entries({ ...DEFAULTS, ...flags })
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([flag, value]) => `--${flag}=${value}`),
]

const NEW = newWith()

/** Every write the run sent, in order, which is the story of what it provisioned. */
const writes = (requests: readonly RecordedRequest[]): string[] =>
  requests
    .filter((request) => request.method !== 'GET')
    .map((request) => `${request.method} ${request.path}`)

let gitConfig: string

beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), 'cloud-new-origin-'))
  const work = join(root, 'work')

  mkdirSync(work)
  execFileSync('git', ['init', '--quiet', '-b', 'main'], { cwd: work })
  writeFileSync(join(work, 'README.md'), 'starter kit\n')
  execFileSync('git', ['add', '.'], { cwd: work })
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--quiet',
      '-m',
      'init',
    ],
    { cwd: work },
  )
  mkdirSync(join(root, 'user'))
  execFileSync('git', ['clone', '--quiet', '--bare', work, join(root, 'user', 'new-app.git')])

  gitConfig = join(root, 'gitconfig')
  writeFileSync(gitConfig, `[url "file://${root}/"]\n\tinsteadOf = https://github.com/\n`)
})

beforeEach(() => {
  vi.stubEnv('GIT_CONFIG_GLOBAL', gitConfig)
  vi.stubEnv('GH_CONFIG_DIR', mkdtempSync(join(tmpdir(), 'cloud-new-gh-')))
  vi.stubEnv('GH_TOKEN', undefined)
  vi.stubEnv('GITHUB_TOKEN', undefined)
  vi.stubEnv('GH_ENTERPRISE_TOKEN', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('new --no-interaction', () => {
  it('creates the application from the starter kit on GitHub', async () => {
    const run = await runCloud(NEW, ROUTES)

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toEqual({
      name: 'new-app',
      repository: 'user/new-app',
      region: 'us-east-2',
      source_control_provider_type: 'github',
      starter_kit: 'laravel-react',
    })
  })

  it('attaches a database to a Laravel kit and deploys again so it picks up the credentials', async () => {
    const run = await runCloud(NEW, ROUTES)

    succeeded(run)
    expect(writes(run.requests)).toEqual([
      'POST /applications',
      'POST /databases/clusters',
      'POST /databases/clusters/db-1/databases',
      'PATCH /environments/env-1',
      'POST /environments/env-1/deployments',
    ])
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      name: 'new_app',
      type: 'laravel_mysql',
      version: '8.4',
      region: 'us-east-2',
      config: { size: 'mysql-flex-512mb', suspend_seconds: 300 },
    })
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      database_schema_id: 'dbs-1',
    })
  })

  it('creates the newest version, whatever order the API listed them in', async () => {
    // Nothing promises `/databases/types` sends versions in order.
    const run = await runCloud(NEW, {
      ...ROUTES,
      'GET /databases/types': {
        data: ROUTES['GET /databases/types'].data.map((type) =>
          type.type === 'laravel_mysql' ? { ...type, versions: ['8.4', '8.0'] } : type,
        ),
      },
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      type: 'laravel_mysql',
      version: '8.4',
    })
  })

  it('falls back to Postgres where MySQL is not offered, and checks its presets instead', async () => {
    const run = await runCloud(newWith({ 'database-preset': 'prod' }), {
      ...ROUTES,
      'GET /databases/types': {
        data: ROUTES['GET /databases/types'].data.map((type) =>
          type.type === 'laravel_mysql' ? { ...type, regions: ['eu-central-1'] } : type,
        ),
      },
    })

    succeeded(run)
    expect(
      run
        .to('GET /databases/presets')
        .every((request) => request.query.get('type') === 'neon_serverless_postgres'),
    ).toBe(true)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({
      type: 'neon_serverless_postgres',
      version: '18',
    })
  })

  it('reports the result, the second deployment included', async () => {
    const run = await runCloud(NEW, ROUTES)

    succeeded(run)
    expect(run.payload).toMatchObject({
      application_id: 'app-1',
      environment_id: 'env-1',
      deployment_id: 'depl-2',
      deployment_status: 'deployment.succeeded',
      url: 'https://store-production.laravel.cloud',
      repository: 'user/new-app',
      failure_reason: null,
    })
    expect((run.payload as { dashboard_url: string }).dashboard_url).toMatch(
      /\/[^/]+\/new-app\/production$/,
    )
    expect((run.payload as { path: string }).path).toMatch(/\/new-app$/)
  })

  it('clones into a directory named after the repository when no path is given', async () => {
    const run = await runCloud(newWith({ path: undefined }), ROUTES)

    succeeded(run)
    expect((run.payload as { path: string }).path).toMatch(/\/new-app$/)
    expect(run.written('new-app/.cloud/config.json')).toMatchObject({ application_id: 'app-1' })
  })

  it('clones the repository and points it at the new application', async () => {
    const run = await runCloud(NEW, ROUTES)

    succeeded(run)
    expect(run.written('new-app/.cloud/config.json')).toEqual({
      organization_id: 'org-1',
      application_id: 'app-1',
    })
  })

  it('attaches a database to the agent kit, which is Laravel without the prefix', async () => {
    const run = await runCloud(newWith({ 'starter-kit': 'agent-kit' }), ROUTES)

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({ starter_kit: 'agent-kit' })
    expect(writes(run.requests)).toContain('POST /databases/clusters')
  })

  it('skips the database for a kit outside Laravel', async () => {
    const run = await runCloud(newWith({ 'starter-kit': 'astro' }), ROUTES)

    succeeded(run)
    expect(writes(run.requests)).toEqual(['POST /applications'])
    expect(run.payload).toMatchObject({ deployment_id: 'depl-1' })
  })

  it.each(['laravel-go', 'laravel-rust'])(
    'creates from %s, which is not a Laravel kit, without a database',
    async (kit) => {
      const run = await runCloud(newWith({ 'starter-kit': kit }), ROUTES)

      succeeded(run)
      expect(run.to('POST /applications')[0]?.body).toMatchObject({ starter_kit: kit })
      expect(writes(run.requests)).toEqual(['POST /applications'])
    },
  )

  it('skips the database when told to', async () => {
    const run = await runCloud(newWith({ database: 'none' }), ROUTES)

    succeeded(run)
    expect(writes(run.requests)).toEqual(['POST /applications'])
  })

  it('provisions the named database for a kit outside Laravel', async () => {
    const run = await runCloud(newWith({ 'starter-kit': 'rails', database: 'postgres17' }), ROUTES)

    succeeded(run)
    expect(run.to('POST /databases/clusters')[0]?.body).toMatchObject({ version: '17' })
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(1)
  })

  it('waits for a queued redeploy to start, then watches it', async () => {
    const run = await runCloud(NEW, {
      ...ROUTES,
      'POST /environments/{environment}/deployments': { status: 202, body: one(queued('pending')) },
      'GET /queued-deployments/{queuedDeployment}': one(queued('promoted', {}, 'depl-2')),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      deployment_id: 'depl-2',
      deployment_status: 'deployment.succeeded',
    })
  })

  it('still clones, and fails with the reason, when a queued redeploy never starts', async () => {
    const run = await runCloud(NEW, {
      ...ROUTES,
      'POST /environments/{environment}/deployments': { status: 202, body: one(queued('pending')) },
      'GET /queued-deployments/{queuedDeployment}': one(
        queued('failed', { failure_reason: 'The database failed to provision' }),
      ),
    })

    expect(run.exitCode).toBe(1)
    expect(run.payload).toMatchObject({
      deployment_id: null,
      failure_reason: 'The database failed to provision',
    })
    expect((run.payload as { path: string | null }).path).toMatch(/\/new-app$/)
  })

  it('fails with the reason when the deployment fails', async () => {
    const failed = deployment('depl-1', 'build.failed', 'npm run build exited 1')
    const run = await runCloud(newWith({ 'starter-kit': 'go' }), {
      ...ROUTES,
      'GET /environments/{environment}/deployments': many([failed]),
      'GET /deployments/{deployment}': one(failed),
    })

    expect(run.exitCode).toBe(1)
    expect(run.payload).toMatchObject({
      deployment_status: 'build.failed',
      failure_reason: 'npm run build exited 1',
    })
  })

  it('waits for Cloud to start the first deployment', async () => {
    let lists = 0
    const run = await runCloud(newWith({ 'starter-kit': 'go' }), {
      ...ROUTES,
      'GET /environments/{environment}/deployments': () => many(lists++ < 1 ? [] : [FIRST]),
    })

    succeeded(run)
    expect(lists).toBe(2)
  })

  it('refuses a clone path that already has files, before creating anything', async () => {
    const run = await runCloud(NEW, ROUTES, { files: { 'new-app/README.md': 'taken' } })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('already exists and is not empty')
    expect(run.error?.code).toBe('invalid_usage')
    expect(writes(run.requests)).toEqual([])
  })

  it('requires a starter kit', async () => {
    const run = await runCloud(newWith({ 'starter-kit': undefined }), ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('laravel-react')
    expect(run.error?.code).toBe('invalid_usage')
    expect(writes(run.requests)).toEqual([])
  })

  it('refuses a repository not named owner/name, before creating anything', async () => {
    const run = await runCloud(newWith({ repository: 'new-app' }), ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.error?.message).toContain('Name the repository as owner/name, not [new-app]')
    expect(writes(run.requests)).toEqual([])
  })

  it('refuses an unknown starter kit', async () => {
    const run = await runCloud(newWith({ 'starter-kit': 'symfony' }), ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown starter kit [symfony]')
    expect(run.error?.code).toBe('invalid_usage')
    expect(writes(run.requests)).toEqual([])
  })

  it('refuses an unknown database before creating anything', async () => {
    const run = await runCloud(newWith({ database: 'oracle' }), ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(writes(run.requests)).toEqual([])
  })

  it('refuses a database type Cloud does not offer before creating anything', async () => {
    const run = await runCloud(newWith({ database: 'mysql' }), {
      ...ROUTES,
      'GET /databases/types': {
        data: ROUTES['GET /databases/types'].data.filter((type) => type.type !== 'laravel_mysql'),
      },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('laravel_mysql')
    expect(writes(run.requests)).toEqual([])
  })

  it('refuses the filesystem root as a clone path before creating anything', async () => {
    const run = await runCloud(newWith({ path: '/' }), ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('already exists and is not empty')
    expect(writes(run.requests)).toEqual([])
  })

  it('refuses an unknown database preset before creating anything', async () => {
    const run = await runCloud(newWith({ 'database-preset': 'huge' }), ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('huge')
    expect(writes(run.requests)).toEqual([])
  })

  it('creates the database at the named preset', async () => {
    const run = await runCloud(newWith({ 'database-preset': 'PROD' }), ROUTES)

    succeeded(run)
    expect(run.to('POST /databases/clusters')).toHaveLength(1)
  })

  it('fails with a reason when the deployment is canceled', async () => {
    const canceled = deployment('depl-1', 'cancelled')
    const run = await runCloud(newWith({ 'starter-kit': 'go' }), {
      ...ROUTES,
      'GET /environments/{environment}/deployments': many([canceled]),
      'GET /deployments/{deployment}': one(canceled),
    })

    expect(run.exitCode).toBe(1)
    expect(run.payload).toMatchObject({ failure_reason: 'The deployment was canceled.' })
  })

  it('fails when the clone fails', async () => {
    const missing = res(
      'applications',
      'app-1',
      {
        ...APPLICATION.attributes,
        repository: { full_name: 'user/missing', default_branch: 'main' },
      },
      APPLICATION.relationships,
    )

    const run = await runCloud(newWith({ 'starter-kit': 'go', repository: 'user/missing' }), {
      ...ROUTES,
      'GET /applications/{application}': one(missing, [organization(), ENVIRONMENT]),
    })

    expect(run.exitCode).toBe(1)
    expect(run.payload).toMatchObject({ repository: 'user/missing', path: null })
    expect((run.payload as { failure_reason: string }).failure_reason).toMatch(
      /^Could not clone user\/missing: .+/,
    )
  })
})
