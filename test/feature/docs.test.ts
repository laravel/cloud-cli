import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

/** A real answer from `laravel.com/cloud/docs/mcp` for "scale to zero", stream framing and all. */
const RECORDED = readFileSync(new URL('../recordings/docs-search.sse', import.meta.url), 'utf8')

const docs = { env: (stub: string) => ({ CLOUD_DOCS_URL: `${stub}/docs` }) }

const answer = (body: string) => ({
  'POST /docs/mcp': { body, headers: { 'content-type': 'text/event-stream' } },
})

const stream = (message: unknown) => `event: message\ndata: ${JSON.stringify(message)}\n\n`

describe('docs', () => {
  it('searches with every word of an unquoted query and emits each section', async () => {
    const run = await runCloud(['docs', 'scale', 'to', 'zero'], answer(RECORDED), docs)

    succeeded(run)
    expect(run.to('POST /docs/mcp')[0]?.body).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'search_laravel_cloud', arguments: { query: 'scale to zero' } },
    })

    const results = run.payload as Record<string, string>[]

    expect(results.length).toBeGreaterThan(1)
    expect(results[0]).toMatchObject({
      title: 'Scale to zero',
      url: 'https://cloud.laravel.com/docs/compute#scale-to-zero',
      markdownUrl: 'https://cloud.laravel.com/docs/compute.md',
      page: 'compute',
    })
    expect(results[0]?.content).toMatch(/^## Scale to zero\n\nYour environment can scale to zero/)
  })

  it('narrows to --fields', async () => {
    const run = await runCloud(
      ['docs', 'scale to zero', '--fields=title,url'],
      answer(RECORDED),
      docs,
    )

    succeeded(run)
    expect((run.payload as unknown[])[0]).toEqual({
      title: 'Scale to zero',
      url: 'https://cloud.laravel.com/docs/compute#scale-to-zero',
    })
  })

  it('reads a plain JSON answer as well as a stream', async () => {
    const run = await runCloud(
      ['docs', 'regions'],
      {
        'POST /docs/mcp': {
          body: {
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [
                {
                  type: 'text',
                  text: 'Title: Regions\nLink: https://cloud.laravel.com/docs/regions\nPage: regions\nContent: ## Regions\n\nPick one.',
                },
              ],
            },
          },
          headers: { 'content-type': 'application/json' },
        },
      },
      docs,
    )

    succeeded(run)
    expect(run.payload).toEqual([
      {
        title: 'Regions',
        url: 'https://cloud.laravel.com/docs/regions',
        markdownUrl: 'https://cloud.laravel.com/docs/regions.md',
        page: 'regions',
        content: '## Regions\n\nPick one.',
      },
    ])
  })

  it('needs a query when nobody can be asked', async () => {
    const run = await runCloud(['docs'], answer(RECORDED), docs)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.to('POST /docs/mcp')).toHaveLength(0)
  })

  it('reports the error the search tool gave', async () => {
    const run = await runCloud(
      ['docs', 'anything'],
      answer(
        stream({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'Search is down' }], isError: true },
        }),
      ),
      docs,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe('Could not search the docs: Search is down')
  })

  it('refuses a result it cannot read rather than emitting it blank', async () => {
    const run = await runCloud(
      ['docs', 'anything'],
      answer(
        stream({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'Hello' }] } }),
      ),
      docs,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('unreadable_response')
  })

  it('refuses a result whose link is not a URL', async () => {
    const run = await runCloud(
      ['docs', 'anything'],
      answer(
        stream({
          jsonrpc: '2.0',
          id: 1,
          result: {
            content: [{ type: 'text', text: 'Title: Regions\nLink: /regions\nContent: x' }],
          },
        }),
      ),
      docs,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('unreadable_response')
  })

  it('names the status when the docs answer with an error', async () => {
    const run = await runCloud(['docs', 'anything'], { 'POST /docs/mcp': { status: 503 } }, docs)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe('Could not search the docs: HTTP 503.')
  })
})

const PAGE = readFileSync(new URL('../recordings/compute.md', import.meta.url), 'utf8')

const served = {
  'GET /docs/compute.md': { body: PAGE, headers: { 'content-type': 'text/markdown' } },
}

describe('docs:read', () => {
  it('emits the page as the site serves it, titled from its heading', async () => {
    const run = await runCloud(['docs:read', 'compute'], served, docs)

    succeeded(run)

    const page = run.payload as Record<string, string>

    expect(page).toMatchObject({ page: 'compute', title: 'Compute' })
    expect(page.url).toMatch(/\/docs\/compute$/)
    expect(page.markdown).toBe(PAGE)
  })

  it('takes a link from a search result as well as a path', async () => {
    const run = await runCloud(
      ['docs:read', 'https://cloud.laravel.com/docs/compute#scale-to-zero'],
      served,
      docs,
    )

    succeeded(run)
    expect(run.to('GET /docs/compute.md')).toHaveLength(1)
  })

  it('says a page is missing rather than emitting an empty one', async () => {
    const run = await runCloud(
      ['docs:read', 'nope'],
      { 'GET /docs/nope.md': { status: 404, body: 'Not found' } },
      docs,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('resource_not_found')
    expect(run.error?.message).toContain('No docs page nope.')
  })

  it('refuses a path with nothing in it before asking for anything', async () => {
    const run = await runCloud(['docs:read', '/'], served, docs)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.requests).toHaveLength(0)
  })
})
