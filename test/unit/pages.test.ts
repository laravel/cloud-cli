import { describe, expect, it } from 'vite-plus/test'
import { toPage } from '../../src/api/pages.js'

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
