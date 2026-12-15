import { describe, expect, it } from 'vite-plus/test'
import { docsTarget } from '../../src/core/docs.js'

describe('docsTarget', () => {
  it('reads a page and anchor under either docs root, and nothing elsewhere', () => {
    expect(docsTarget('https://cloud.laravel.com/docs/queues.md#workers')).toEqual({
      page: 'queues',
      anchor: 'workers',
    })
    expect(docsTarget('https://laravel.com/cloud/docs/compute')).toEqual({
      page: 'compute',
      anchor: null,
    })
    expect(docsTarget('https://laravel.com/docs/octane')).toBeNull()
  })

  it('keeps an anchor it cannot decode as written', () => {
    expect(docsTarget('https://laravel.com/cloud/docs/compute#100%')).toEqual({
      page: 'compute',
      anchor: '100%',
    })
  })
})
