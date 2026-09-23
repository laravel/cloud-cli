import { describe, expect, it } from 'vite-plus/test'
import { ORGANIZATION, application, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'
import type { RecordedRequest } from '../helpers/stub-api.js'

const cache = (n: number) =>
  res('caches', `cache-${n}`, {
    type: 'laravel_valkey',
    name: `sessions-${n}`,
    status: 'running',
    region: 'us-east-2',
    size: 'valkey-flex-250mb',
  })

/** A Laravel paginator over `items`, a hundred a page, the way every list endpoint answers. */
const paginated =
  <T>(items: readonly T[]) =>
  (request: RecordedRequest) => {
    const page = Number(request.query.get('page') ?? '1')
    const lastPage = Math.max(1, Math.ceil(items.length / 100))

    return {
      data: items.slice((page - 1) * 100, page * 100),
      meta: { current_page: page, last_page: lastPage, per_page: 100, total: items.length },
    }
  }

const caches = (count: number) => ({
  'GET /caches': paginated(Array.from({ length: count }, (_, i) => cache(i + 1))),
})

const pagesAsked = (requests: readonly RecordedRequest[]) =>
  requests.map((request) => request.query.get('page'))

describe('a *:list', () => {
  it('walks every page into the one array --json has always been', async () => {
    const run = await runCloud(['cache:list'], { ...ORGANIZATION, ...caches(250) })

    succeeded(run)
    expect(run.payload).toHaveLength(250)
    expect(pagesAsked(run.to('GET /caches'))).toEqual(['1', '2', '3'])
    expect(run.stderr).toBe('')
  })

  it('asks for the page size it gets', async () => {
    const run = await runCloud(['cache:list'], { ...ORGANIZATION, ...caches(1) })

    expect(run.to('GET /caches')[0]?.query.get('per_page')).toBe('100')
  })

  it('stops at a thousand by default and says so on stderr', async () => {
    const run = await runCloud(['cache:list'], { ...ORGANIZATION, ...caches(1500) })

    succeeded(run)
    expect(run.payload).toHaveLength(1000)
    expect(run.to('GET /caches')).toHaveLength(10)
    expect(JSON.parse(run.stderr)).toEqual({
      warning: true,
      message:
        'Showing the first 1,000 of 1,500. Pass --limit to fetch more, or --limit=0 for all of them.',
    })
  })

  it('takes --limit', async () => {
    const run = await runCloud(['cache:list', '--limit=150'], { ...ORGANIZATION, ...caches(1500) })

    expect(run.payload).toHaveLength(150)
    expect(run.to('GET /caches')).toHaveLength(2)
  })

  it('takes --limit=0 as all of them', async () => {
    const run = await runCloud(['cache:list', '--limit=0'], { ...ORGANIZATION, ...caches(1500) })

    expect(run.payload).toHaveLength(1500)
    expect(run.stderr).toBe('')
  })

  it('still emits a bare empty array', async () => {
    const run = await runCloud(['cache:list'], { ...ORGANIZATION, ...caches(0) })

    succeeded(run)
    expect(run.payload).toEqual([])
  })
})

describe('resolving by name', () => {
  it('finds a resource past the first page', async () => {
    const run = await runCloud(['cache:get', 'sessions-250'], {
      ...ORGANIZATION,
      ...caches(300),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'cache-250' })
    expect(pagesAsked(run.to('GET /caches'))).toEqual(['1', '2', '3'])
    expect(run.unmatched).toEqual([])
  })

  it('refuses at the ceiling rather than report a miss it cannot be sure of', async () => {
    const run = await runCloud(['cache:get', 'nowhere'], { ...ORGANIZATION, ...caches(5100) })

    expect(run.exitCode).toBe(1)
    expect(run.error).toMatchObject({
      code: 'too_many_results',
      message:
        'Stopped after 5,000 caches, the most the CLI reads in one go. Provide a cache ID or name.',
    })
    expect(run.to('GET /caches')).toHaveLength(50)
  })

  it('filters on the server where it can, and picks the exact name out of a partial match', async () => {
    const run = await runCloud(['application:get', 'Store'], {
      ...ORGANIZATION,
      'GET /applications': (request: RecordedRequest) => ({
        data:
          request.query.get('filter[name]') === 'Store'
            ? [
                res('applications', 'app-2', { name: 'Store Staging', slug: 'store-staging' }),
                application(),
              ]
            : [],
        meta: { current_page: 1, last_page: 1, total: 2 },
      }),
      'GET /applications/{application}': { data: application() },
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'app-1' })
    expect(run.to('GET /applications')).toHaveLength(1)
  })
})
