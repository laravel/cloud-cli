import { describe, expect, it } from 'vite-plus/test'
import { ORGANIZATION, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'
import type { RecordedRequest } from '../helpers/stub-api.js'

const environment = res('environments', 'env-1', { name: 'production' })

/** Two pages that include the same environment, as two applications in it would. */
const applications = (request: RecordedRequest) => {
  const page = Number(request.query.get('page') ?? '1')

  return {
    data: [res('applications', `app-${page}`, { name: `App ${page}` })],
    included: [environment],
    meta: { current_page: page, last_page: 2, per_page: 100, total: 2 },
    links: { next: page === 1 ? 'https://elsewhere.example/api/applications?page=2' : null },
  }
}

describe('api', () => {
  it('sends a GET with its fields in the query and emits the body as it came', async () => {
    const run = await runCloud(
      ['api', 'applications', '-X', 'GET', '-F', 'filter[name]=store', '-f', 'page=2'],
      {
        ...ORGANIZATION,
        'GET /applications': { data: [], meta: { current_page: 2, last_page: 2 } },
      },
    )

    succeeded(run)

    const [request] = run.to('GET /applications')

    expect(request?.query.get('filter[name]')).toBe('store')
    expect(request?.query.get('page')).toBe('2')
    expect(run.payload).toEqual({ data: [], meta: { current_page: 2, last_page: 2 } })
  })

  it('posts typed fields with brackets read as nesting', async () => {
    const run = await runCloud(
      [
        'api',
        '/api/caches',
        '-F',
        'name=sessions',
        '-F',
        'size=250',
        '-F',
        'auto_upgrade_enabled=true',
        '-F',
        'config[maxmemory_policy]=allkeys-lru',
        '-F',
        'ids[]=a',
        '-F',
        'ids[]=b',
        '-f',
        'version=7',
      ],
      { ...ORGANIZATION, 'POST /caches': { status: 201, body: { data: { id: 'cache-1' } } } },
    )

    succeeded(run)
    expect(run.to('POST /caches')[0]?.body).toEqual({
      name: 'sessions',
      size: 250,
      auto_upgrade_enabled: true,
      config: { maxmemory_policy: 'allkeys-lru' },
      ids: ['a', 'b'],
      version: '7',
    })
    expect(run.payload).toEqual({ data: { id: 'cache-1' } })
  })

  it('fills {environment} from .cloud/config.json', async () => {
    const run = await runCloud(
      ['api', '/environments/{environment}/commands', '-F', 'command=php artisan about'],
      { ...ORGANIZATION, 'POST /environments/env-9/commands': { data: { id: 'cmd-1' } } },
      { files: { '.cloud/config.json': JSON.stringify({ environment_id: 'env-9' }) } },
    )

    succeeded(run)
    expect(run.to('POST /environments/env-9/commands')[0]?.body).toEqual({
      command: 'php artisan about',
    })
  })

  it('refuses a placeholder with nothing to fill it, before a request', async () => {
    const run = await runCloud(['api', '/environments/{environment}'], ORGANIZATION)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('repo:config')
    expect(run.requests).toHaveLength(0)
  })

  it('refuses a URL on another host, so the token stays home', async () => {
    const run = await runCloud(['api', 'https://elsewhere.example/api/applications'], ORGANIZATION)

    expect(run.exitCode).not.toBe(0)
    expect(run.requests).toHaveLength(0)
  })

  it('needs --force to DELETE headless', async () => {
    const routes = { ...ORGANIZATION, 'DELETE /caches/{cache}': { status: 204 } }
    const refused = await runCloud(['api', '/caches/cache-1', '-X', 'delete'], routes)

    expect(refused.exitCode).not.toBe(0)
    expect(refused.error?.code).toBe('force_required')
    expect(refused.to('DELETE /caches/{cache}')).toHaveLength(0)

    const forced = await runCloud(['api', '/caches/cache-1', '-X', 'DELETE', '--force'], routes)

    succeeded(forced)
    expect(forced.to('DELETE /caches/{cache}')).toHaveLength(1)
  })

  it('emits the API body for a 422 and exits 5', async () => {
    const body = { message: 'The name field is required.', errors: { name: ['Required.'] } }
    const run = await runCloud(['api', '/caches', '-X', 'POST'], {
      ...ORGANIZATION,
      'POST /caches': { status: 422, body },
    })

    expect(run.exitCode).toBe(5)
    expect(run.payload).toEqual(body)
  })

  it('masks secret-named keys unless --show-sensitive', async () => {
    const routes = {
      ...ORGANIZATION,
      'GET /environments/{environment}': { data: { attributes: { password: 'hunter2' } } },
    }
    const masked = await runCloud(['api', '/environments/env-1'], routes)

    succeeded(masked)
    expect(JSON.stringify(masked.payload)).not.toContain('hunter2')

    const shown = await runCloud(['api', '/environments/env-1', '--show-sensitive'], routes)

    expect(JSON.stringify(shown.payload)).toContain('hunter2')
  })

  it('walks page numbers and merges the pages into one document', async () => {
    const run = await runCloud(['api', '/applications', '--paginate'], {
      ...ORGANIZATION,
      'GET /applications': applications,
    })

    succeeded(run)
    expect(run.to('GET /applications').map((request) => request.query.get('page'))).toEqual([
      '1',
      '2',
    ])
    expect(run.payload).toEqual({
      data: [
        res('applications', 'app-1', { name: 'App 1' }),
        res('applications', 'app-2', { name: 'App 2' }),
      ],
      included: [environment],
    })
    expect(run.unmatched).toHaveLength(0)
  })

  it('stops paginating at --limit and warns', async () => {
    const run = await runCloud(['api', '/applications', '--paginate', '--limit=1'], {
      ...ORGANIZATION,
      'GET /applications': applications,
    })

    succeeded(run)
    expect(run.to('GET /applications')).toHaveLength(1)
    expect((run.payload as { data: unknown[] }).data).toHaveLength(1)
    expect(run.stderr).toContain('"warning":true')
  })

  it('refuses --paginate on anything but GET, before a request', async () => {
    const run = await runCloud(['api', '/applications', '-X', 'POST', '--paginate'], ORGANIZATION)

    expect(run.exitCode).not.toBe(0)
    expect(run.requests).toHaveLength(0)
  })
})
