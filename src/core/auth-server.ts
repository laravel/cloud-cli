import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { createServer as createSocketServer } from 'node:net'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { FAILURE_HTML, SUCCESS_HTML } from './auth-pages.js'

/**
 * The localhost page Cloud redirects back to after signing in, and the port it is served on.
 *
 * The port is not incidental: it is sent to the API to build the redirect URI, so Cloud may only
 * accept ones it knows. Keep the scan starting at 49513 rather than asking the OS for any free
 * port.
 */

const FIRST_PORT = 49513
const MAX_ATTEMPTS = 100

/** Long enough to find the password manager, short enough that a forgotten tab gives up. */
const TIMEOUT_MS = 300_000

export async function findAvailablePort(): Promise<number | null> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const port = FIRST_PORT + attempt

    if (await isFree(port)) {
      return port
    }
  }

  return null
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createSocketServer()

    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })
}

/**
 * PKCE (RFC 7636) for the loopback redirect.
 *
 * The port is predictable and any page open in the browser can request it, so without this a code
 * from someone else's login is exchanged for tokens to *their* organization. The verifier lets the
 * API refuse a code issued to a session this process did not create. The `state` the API returns
 * with the session is what lets the callback ignore everyone else's requests in the meantime.
 */
export type Pkce = { verifier: string; challenge: string }

export function pkce(): Pkce {
  const verifier = randomBytes(32).toString('base64url')

  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

/**
 * Serves until the browser comes back with a code and the `state` the API gave this session, or
 * until it gives up waiting. Resolves with `null` on a timeout, which is what "canceled" looks
 * like from here.
 *
 * Anything else is answered and ignored rather than ending the wait, so a stray request cannot
 * cancel a sign-in in progress.
 */
export function waitForExchangeCode(
  port: number,
  state: string,
  signal?: AbortSignal,
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false

    const server = createServer((request, response) => {
      const code = codeFrom(request.url ?? '', state)

      // `Connection: close` so the socket ends with the body rather than lingering on keep-alive
      // and holding `server.close()` open. Without it the page has to be torn out from under the
      // browser, which is a connection reset where a success page should be.
      response.writeHead(code === null ? 400 : 200, {
        'Content-Type': 'text/html',
        Connection: 'close',
      })

      response.end(code === null ? FAILURE_HTML : SUCCESS_HTML)

      if (code !== null) {
        response.once('finish', () => finish(code))
      }
    })

    const timer = setTimeout(() => finish(null), TIMEOUT_MS)

    function finish(code: string | null): void {
      if (settled) {
        return
      }

      settled = true
      clearTimeout(timer)

      // Nothing is waiting on a page when this is a timeout, so any open socket can go.
      if (code === null) {
        server.closeAllConnections()
      }

      server.close(() => resolve(code))
    }

    server.once('error', () => finish(null))
    signal?.addEventListener('abort', () => finish(null), { once: true })
    server.listen(port, '127.0.0.1')
  })
}

/**
 * The same code, pasted by hand. When the browser is on another machine (the CLI on a remote VM,
 * over SSH, in a container) its redirect to localhost goes nowhere, but the address bar still holds
 * the URL, code and state included. The state is checked as the callback checks it, so a pasted
 * URL is no easier to forge than a request to the port.
 *
 * Resolves with `null` once `signal` aborts (the callback won) or `input` ends. A line that is not
 * this session's URL is answered with `rejected` and the prompt asked again.
 */
export function waitForPastedCode(
  state: string,
  io: { input: Readable; output: Writable; prompt: string; rejected: string },
  signal?: AbortSignal,
): Promise<string | null> {
  return new Promise((resolve) => {
    const lines = createInterface({ input: io.input, output: io.output, terminal: false })
    let settled = false

    function finish(code: string | null): void {
      if (settled) {
        return
      }

      settled = true
      lines.close()
      resolve(code)
    }

    lines.on('line', (line) => {
      const pasted = line.trim()

      if (pasted === '') {
        return
      }

      const code = codeFrom(pasted, state)

      if (code !== null) {
        finish(code)

        return
      }

      io.output.write(`${io.rejected}\n${io.prompt}`)
    })

    lines.once('close', () => finish(null))

    // The callback won: end the prompt's line so what follows starts on its own.
    signal?.addEventListener(
      'abort',
      () => {
        if (!settled) {
          io.output.write('\n')
        }

        finish(null)
      },
      { once: true },
    )

    io.output.write(io.prompt)
  })
}

function codeFrom(url: string, expected: string): string | null {
  const query = url.indexOf('?')

  if (query === -1) {
    return null
  }

  const params = new URLSearchParams(url.slice(query + 1))
  const code = params.get('exchange_code')

  if (code === null || code === '' || !sameState(params.get('state'), expected)) {
    return null
  }

  return code
}

function sameState(given: string | null, expected: string): boolean {
  if (given === null) {
    return false
  }

  const a = Buffer.from(given)
  const b = Buffer.from(expected)

  return a.length === b.length && timingSafeEqual(a, b)
}
