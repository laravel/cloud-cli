import { readFileSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import { KEY, renderView } from '@laravel/baton/testing'
import { describe, expect, it } from 'vite-plus/test'
import { closingLine, docsTarget, type DocsPage, type DocsResult } from '../../src/core/docs.js'
import { docsView } from '../../src/ui/views/docs.js'

/** A real page, served at `laravel.com/cloud/docs/compute.md`. */
const COMPUTE: DocsPage = {
  page: 'compute',
  title: 'Compute',
  url: 'https://laravel.com/cloud/docs/compute',
  markdown: readFileSync(new URL('../recordings/compute.md', import.meta.url), 'utf8'),
}

/** A real page, served at `laravel.com/cloud/docs/queues.md`, which `compute` links to. */
const QUEUES: DocsPage = {
  page: 'queues',
  title: 'Managed Queues',
  url: 'https://laravel.com/cloud/docs/queues',
  markdown: readFileSync(new URL('../recordings/queues.md', import.meta.url), 'utf8'),
}

const PAGES: Record<string, DocsPage> = { compute: COMPUTE, queues: QUEUES }

const RESULTS: DocsResult[] = [
  {
    title: 'Scale to zero',
    url: 'https://cloud.laravel.com/docs/compute#scale-to-zero',
    markdownUrl: 'https://cloud.laravel.com/docs/compute.md',
    page: 'compute',
    content: '',
  },
  {
    title: 'Scale to zero',
    url: 'https://cloud.laravel.com/docs/resources/caches/valkey#scale-to-zero',
    markdownUrl: 'https://cloud.laravel.com/docs/resources/caches/valkey.md',
    page: 'resources/caches/valkey',
    content: '',
  },
]

const settle = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms))

function view(overrides: Partial<Parameters<typeof docsView>[0]> = {}) {
  const searched: string[] = []
  const read: string[] = []
  const opened: string[] = []

  const rendered = renderView(
    docsView({
      search: (query) => {
        searched.push(query)

        return Promise.resolve(RESULTS)
      },
      read: (page) => {
        read.push(page)

        return Promise.resolve(PAGES[page] ?? null)
      },
      open: (url) => {
        opened.push(url)

        return Promise.resolve()
      },
      target: docsTarget,
      root: 'https://laravel.com/cloud/docs',
      ...overrides,
    }),
    { columns: 100 },
  )

  return { rendered, searched, read, opened }
}

describe('docs view', () => {
  it('searches once typing pauses, not on every key', async () => {
    const { rendered, searched } = view()

    await rendered.press('s', 'c', 'a', 'l', 'e')
    await settle()

    expect(searched).toEqual(['scale'])
    expect(rendered.frame()).toContain('/resources/caches/valkey')
  })

  it('keeps the results where they are while the next search runs', async () => {
    const { rendered } = view({ query: 'scale' })

    await settle()

    const row = (frame: string) => frame.split('\n').findIndex((text) => text.includes('/compute'))
    const before = rendered.frame()

    await rendered.press('s')

    expect(rendered.frame()).not.toContain('◆')
    expect(row(rendered.frame())).toBe(row(before))

    await settle()

    expect(rendered.frame()).toContain('◆')
    expect(row(rendered.frame())).toBe(row(before))
  })

  it('opens the chosen result at the section that matched', async () => {
    const { rendered, read } = view({ query: 'scale to zero' })

    await settle()
    await rendered.press(KEY.enter)
    await settle(20)

    expect(read).toEqual(['compute'])
    expect(rendered.frame().split('\n')[3]).toContain('Scale to zero')
  })

  it('goes back to the results on Escape, and quits from there', async () => {
    const { rendered } = view({ query: 'scale to zero' })

    await settle()
    await rendered.press(KEY.enter)
    await settle(20)
    await rendered.press(KEY.escape)
    await settle(40)

    expect(rendered.frame()).toContain('navigate')

    await rendered.press(KEY.escape)
    await settle(40)

    expect(rendered.result()).toEqual({
      answered: { query: 'scale to zero', page: COMPUTE },
    })
  })

  it('draws a scrollbar whose thumb follows the page', async () => {
    const { rendered } = view({ page: COMPUTE })

    // The header and its rule come first; the body runs to the footer's rule.
    const thumb = () =>
      rendered
        .frame()
        .split('\n')
        .slice(2, -2)
        .map((text, row) => (text.endsWith('┃') ? row : -1))
        .filter((row) => row !== -1)

    const atTop = thumb()

    expect(atTop[0]).toBe(0)
    expect(atTop.length).toBeGreaterThan(0)

    await rendered.press('G')

    const atEnd = thumb()
    const rows = rendered.frame().split('\n').slice(2, -2).length

    expect(atEnd.at(-1)).toBe(rows - 1)
    expect(atEnd).toHaveLength(atTop.length)
  })

  it('opens the page in the browser on `o`', async () => {
    const { rendered, opened } = view({ page: COMPUTE })

    await rendered.press('o')

    expect(opened).toEqual(['https://laravel.com/cloud/docs/compute'])
  })

  /** Tabs through each screen's links, a screen at a time, until the one saying `label` is focused. */
  async function focusOn(rendered: ReturnType<typeof view>['rendered'], label: string) {
    const focused = () =>
      rendered
        .raw()
        .split('\n')
        .some((row) => row.includes('\u001B[7m') && stripVTControlCharacters(row).includes(label))

    for (let screen = 0; screen < 60 && !focused(); screen++) {
      for (let tab = 0; tab < 20 && !focused(); tab++) {
        await rendered.press(KEY.tab)
      }

      if (!focused()) {
        await rendered.press(KEY.space)
      }
    }

    expect(focused()).toBe(true)
  }

  it('reads a linked docs page in place, and goes back to where it was', async () => {
    const { rendered, read } = view({ page: COMPUTE })

    await focusOn(rendered, 'queue workers')

    const before = rendered.frame()

    await rendered.press(KEY.enter)
    await settle(20)

    expect(read).toEqual(['queues'])
    expect(rendered.frame().split('\n')[0]).toContain('Managed Queues')

    await rendered.press(KEY.escape)

    expect(rendered.frame()).toBe(before)
  })

  it('scrolls to the heading an anchor names', async () => {
    const { rendered, read } = view({ page: COMPUTE })

    await focusOn(rendered, 'memory-based estimate')
    await rendered.press(KEY.enter)

    expect(read).toEqual([])
    expect(rendered.frame().split('\n')[3]).toContain('Memory-based estimate')

    await rendered.press(KEY.escape)

    expect(rendered.frame()).toContain('memory-based estimate')
  })

  it('opens a link to anywhere else in the browser', async () => {
    const { rendered, read, opened } = view({ page: COMPUTE })

    await focusOn(rendered, 'Laravel Octane documentation')
    await rendered.press(KEY.enter)

    expect(read).toEqual([])
    expect(opened).toEqual(['https://laravel.com/docs/octane'])
  })

  it('leaves a line naming the last page read, or the last search, or how to search', () => {
    expect(closingLine({ query: 'scale', page: COMPUTE })).toBe(
      'Last page read: https://laravel.com/cloud/docs/compute',
    )
    expect(closingLine({ query: 'scale', page: null })).toBe(
      'Search again with `cloud docs scale`.',
    )
    expect(closingLine({ query: '', page: null })).toBe(
      'Search the docs with `cloud docs <query>`.',
    )
  })
})
