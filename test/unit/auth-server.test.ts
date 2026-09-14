import { describe, expect, it } from 'vite-plus/test'
import { findAvailablePort, waitForExchangeCode } from '../../src/core/auth-server.js'

/**
 * The callback server is the one part of `auth` that cannot be exercised against the API, and a
 * mistake in it looks like "authentication timed out" rather than an error.
 */

const get = (port: number | null, path: string): Promise<Response> =>
  fetch(`http://127.0.0.1:${port ?? 0}${path}`)

describe('the auth callback server', () => {
  it('scans from the port Cloud expects', async () => {
    const port = await findAvailablePort()

    expect(port).toBeGreaterThanOrEqual(49513)
    expect(port).toBeLessThan(49513 + 100)
  })

  it('resolves with the code the browser comes back with', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0)

    const response = await get(port, '/?exchange_code=abc123')

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Authentication Successful')
    await expect(waiting).resolves.toBe('abc123')
  })

  it('url-decodes the code', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0)

    await get(port, '/?exchange_code=a%2Fb%2Bc')

    await expect(waiting).resolves.toBe('a/b+c')
  })

  it('keeps waiting after a request that carries no code', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0)

    const rejected = await get(port, '/favicon.ico')

    expect(rejected.status).toBe(400)
    expect(await rejected.text()).toContain('Authentication Failed')

    await get(port, '/?exchange_code=late')

    await expect(waiting).resolves.toBe('late')
  })

  it('frees the port once it is done', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0)

    await get(port, '/?exchange_code=done')
    await waiting

    await expect(findAvailablePort()).resolves.toBe(port)
  })
})
