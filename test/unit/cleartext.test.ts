import { afterEach, describe, expect, it } from 'vite-plus/test'
import { sendsTokenInCleartext } from '../../src/core/cloud.js'

const original = process.env.CLOUD_BASE_URL

afterEach(() => {
  process.env.CLOUD_BASE_URL = original
})

const at = (url: string | undefined): boolean => {
  if (url === undefined) {
    delete process.env.CLOUD_BASE_URL
  } else {
    process.env.CLOUD_BASE_URL = url
  }

  return sendsTokenInCleartext()
}

describe('sendsTokenInCleartext', () => {
  it('is false for https, including the default and a bare host', () => {
    expect(at(undefined)).toBe(false)
    expect(at('https://staging.cloud.laravel.com')).toBe(false)
    expect(at('staging.cloud.laravel.com')).toBe(false)
  })

  it('is false for http that never leaves the machine', () => {
    for (const url of [
      'http://localhost:8000',
      'http://127.0.0.1:49513',
      'http://[::1]:8000',
      'http://cloud.test',
      'http://cloud.localhost',
    ]) {
      expect(at(url), url).toBe(false)
    }
  })

  it('is true for http to anywhere else', () => {
    expect(at('http://staging.cloud.laravel.com')).toBe(true)
    expect(at('http://10.0.0.5')).toBe(true)
  })
})
