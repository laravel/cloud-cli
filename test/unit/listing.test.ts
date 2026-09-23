import { describe, expect, it } from 'vite-plus/test'
import { toPage, type Page } from '../../src/api/pages.js'
import { allOf, CEILING, listing } from '../../src/core/listing.js'

/** `count` items served a hundred at a time, and a record of which pages were asked for. */
function pages(count: number) {
  const asked: number[] = []
  const lastPage = Math.max(1, Math.ceil(count / 100))

  const fetchPage = async (page: number): Promise<Page<number>> => {
    asked.push(page)

    const start = (page - 1) * 100
    const items = Array.from(
      { length: Math.max(0, Math.min(100, count - start)) },
      (_, i) => start + i,
    )

    return { items, last: page >= lastPage, total: count }
  }

  return { fetchPage, asked }
}

describe('listing', () => {
  it('fetches nothing until asked', () => {
    const { fetchPage, asked } = pages(250)

    listing(fetchPage)

    expect(asked).toEqual([])
  })

  it('walks every page', async () => {
    const { fetchPage, asked } = pages(250)
    const source = listing(fetchPage)

    expect(await source.all()).toHaveLength(250)
    expect(asked).toEqual([1, 2, 3])
    expect(source.done).toBe(true)
    expect(source.truncated).toBe(false)
    expect(source.total).toBe(250)
  })

  it('stops at the first match', async () => {
    const { fetchPage, asked } = pages(1000)

    expect(await listing(fetchPage).find((n) => n === 150)).toBe(150)
    expect(asked).toEqual([1, 2])
  })

  it('walks to the end when there is no match', async () => {
    const { fetchPage, asked } = pages(250)

    expect(await listing(fetchPage).find((n) => n === -1)).toBeUndefined()
    expect(asked).toEqual([1, 2, 3])
  })

  it('clips to the limit and says it was cut short', async () => {
    const { fetchPage, asked } = pages(20000)
    const source = listing(fetchPage, { limit: 150 })

    expect(await source.all()).toHaveLength(150)
    expect(asked).toEqual([1, 2])
    expect(source.truncated).toBe(true)
  })

  it('is not truncated when the limit lands exactly on the end', async () => {
    const { fetchPage } = pages(200)
    const source = listing(fetchPage, { limit: 200 })

    await source.all()

    expect(source.truncated).toBe(false)
  })

  it('is truncated when the limit lands on a page boundary with more behind it', async () => {
    const { fetchPage, asked } = pages(300)
    const source = listing(fetchPage, { limit: 200 })

    await source.all()

    expect(asked).toEqual([1, 2])
    expect(source.truncated).toBe(true)
  })

  it('shares a request in flight', async () => {
    const { fetchPage, asked } = pages(250)
    const source = listing(fetchPage)

    await Promise.all([source.more(), source.more()])

    expect(asked).toEqual([1])
    expect(source.items).toHaveLength(100)
  })

  it('stops on an empty page even when the API claims there is more', async () => {
    const asked: number[] = []

    const source = listing(async (page) => {
      asked.push(page)

      return { items: [], last: false, total: null }
    })

    await source.all()

    expect(asked).toEqual([1])
  })

  it('allOf reads everything', async () => {
    const { fetchPage } = pages(250)

    expect(await allOf(fetchPage, 'numbers')).toHaveLength(250)
  })

  it('refuses a walk past the ceiling rather than answer from part of the list', async () => {
    const { fetchPage, asked } = pages(CEILING + 1)

    await expect(allOf(fetchPage, 'applications')).rejects.toThrow(
      'Stopped after 5,000 applications, the most the CLI reads in one go.',
    )
    expect(asked).toHaveLength(CEILING / 100)
  })

  it('refuses a lookup that reaches the ceiling without a match', async () => {
    const { fetchPage } = pages(20000)
    const source = listing(fetchPage, { noun: 'caches', hint: 'Provide a cache ID.' })

    await expect(source.find((n) => n === -1)).rejects.toThrow(
      'Stopped after 5,000 caches, the most the CLI reads in one go. Provide a cache ID.',
    )
  })

  it('still finds a match before the ceiling', async () => {
    const { fetchPage } = pages(20000)

    expect(await listing(fetchPage).find((n) => n === CEILING - 1)).toBe(CEILING - 1)
  })

  it('reads exactly the ceiling without complaint', async () => {
    const { fetchPage } = pages(CEILING)

    expect(await allOf(fetchPage, 'numbers')).toHaveLength(CEILING)
  })

  it('has no ceiling under an explicit limit, even an infinite one', async () => {
    const { fetchPage } = pages(CEILING + 100)

    const everything = await listing(fetchPage, { limit: Number.POSITIVE_INFINITY }).all()

    expect(everything).toHaveLength(CEILING + 100)
  })

  it('stops a table at the ceiling without failing it', async () => {
    const { fetchPage } = pages(CEILING + 100)
    const source = listing(fetchPage)

    while (!source.done) {
      await source.more()
    }

    expect(source.items).toHaveLength(CEILING)
    expect(source.truncated).toBe(true)
  })
})

describe('toPage', () => {
  it('reads the paginator', () => {
    const page = toPage(
      { data: [1, 2], meta: { current_page: 1, last_page: 3, total: 250 } },
      (n) => n * 10,
    )

    expect(page).toEqual({ items: [10, 20], last: false, total: 250 })
  })

  it('treats a response with no meta as the only page', () => {
    expect(toPage({ data: [1] }, (n) => n)).toEqual({ items: [1], last: true, total: null })
  })

  it('knows the last page', () => {
    expect(
      toPage({ data: [], meta: { current_page: 3, last_page: 3, total: 250 } }, (n) => n).last,
    ).toBe(true)
  })
})
