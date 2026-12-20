import { createHash } from 'node:crypto'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vite-plus/test'
import {
  findAvailablePort,
  pkce,
  waitForExchangeCode,
  waitForPastedCode,
} from '../../src/core/auth-server.js'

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
    const waiting = waitForExchangeCode(port ?? 0, 'expected')

    const response = await get(port, '/?exchange_code=abc123&state=expected')

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Authentication Successful')
    await expect(waiting).resolves.toBe('abc123')
  })

  it('url-decodes the code', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0, 'expected')

    await get(port, '/?exchange_code=a%2Fb%2Bc&state=expected')

    await expect(waiting).resolves.toBe('a/b+c')
  })

  it('keeps waiting after a request that carries no code', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0, 'expected')

    const rejected = await get(port, '/favicon.ico')

    expect(rejected.status).toBe(400)
    expect(await rejected.text()).toContain('Authentication Failed')

    await get(port, '/?exchange_code=late&state=expected')

    await expect(waiting).resolves.toBe('late')
  })

  it('frees the port once it is done', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0, 'expected')

    await get(port, '/?exchange_code=done&state=expected')
    await waiting

    await expect(findAvailablePort()).resolves.toBe(port)
  })

  it('keeps waiting after a code with no state', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0, 'expected')

    const rejected = await get(port, '/?exchange_code=injected')

    expect(rejected.status).toBe(400)

    await get(port, '/?exchange_code=ours&state=expected')

    await expect(waiting).resolves.toBe('ours')
  })

  it('keeps waiting after a code with the wrong state', async () => {
    const port = await findAvailablePort()
    const waiting = waitForExchangeCode(port ?? 0, 'expected')

    expect((await get(port, '/?exchange_code=injected&state=guessed')).status).toBe(400)
    expect((await get(port, '/?exchange_code=injected&state=expecte')).status).toBe(400)

    await get(port, '/?exchange_code=ours&state=expected')

    await expect(waiting).resolves.toBe('ours')
  })
})

describe('PKCE', () => {
  it('derives the challenge as S256 of the verifier', () => {
    const { verifier, challenge } = pkce()

    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
  })

  it('makes a verifier RFC 7636 accepts', () => {
    expect(pkce().verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
  })

  it('is fresh every time', () => {
    expect(pkce().verifier).not.toBe(pkce().verifier)
  })
})

/** The same check as the callback's, for a browser that cannot reach this machine's localhost. */
describe('a pasted redirect URL', () => {
  const paste = (state: string, signal?: AbortSignal) => {
    const input = new PassThrough()
    const output = new PassThrough()
    let written = ''

    output.on('data', (chunk: Buffer) => {
      written += chunk.toString()
    })

    const waiting = waitForPastedCode(
      state,
      { input, output, prompt: 'Paste: ', rejected: 'Not this session.' },
      signal,
    )

    return { input, waiting, written: () => written }
  }

  it('resolves with the code in the URL the browser was sent to', async () => {
    const { input, waiting } = paste('expected')

    input.write('  http://localhost:49513/?exchange_code=a%2Fb&state=expected  \n')

    await expect(waiting).resolves.toBe('a/b')
  })

  it('asks again after a URL with the wrong state, or none', async () => {
    const { input, waiting, written } = paste('expected')

    input.write('http://localhost:49513/?exchange_code=injected&state=theirs\n')
    input.write('http://localhost:49513/?exchange_code=injected\n')
    input.write('not a url\n')
    input.write('http://localhost:49513/?exchange_code=ours&state=expected\n')

    await expect(waiting).resolves.toBe('ours')
    expect(written().match(/Not this session\./g)).toHaveLength(3)
  })

  it('gives up when the callback wins', async () => {
    const done = new AbortController()
    const { input, waiting } = paste('expected', done.signal)

    done.abort()

    await expect(waiting).resolves.toBeNull()
    expect(input.listenerCount('data')).toBe(0)
  })

  it('gives up when input ends', async () => {
    const { input, waiting } = paste('expected')

    input.end()

    await expect(waiting).resolves.toBeNull()
  })
})

describe('the callback once a pasted URL wins', () => {
  it('frees the port', async () => {
    const port = await findAvailablePort()
    const done = new AbortController()
    const waiting = waitForExchangeCode(port ?? 0, 'expected', done.signal)

    done.abort()

    await expect(waiting).resolves.toBeNull()
    await expect(findAvailablePort()).resolves.toBe(port)
  })
})
