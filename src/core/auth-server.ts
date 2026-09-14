import { createServer } from 'node:http'
import { createServer as createSocketServer } from 'node:net'
import { FAILURE_HTML, SUCCESS_HTML } from './auth-pages.js'

/**
 * The localhost page Cloud redirects back to after signing in, and the port it is served on.
 *
 * The port is not incidental: it is sent to the API to build the redirect URI, so Cloud may only
 * accept ones it knows. Keep the scan starting at 49513 rather than asking the OS for any free
 * port. Port of `Auth::findAvailablePort` and `Auth::startServer`.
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
 * Serves until the browser comes back with a code, or until it gives up waiting. Resolves with
 * `null` on a timeout, which is what "cancelled" looks like from here.
 */
export function waitForExchangeCode(port: number): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false

    const server = createServer((request, response) => {
      const code = codeFrom(request.url ?? '')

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
    server.listen(port, '127.0.0.1')
  })
}

function codeFrom(url: string): string | null {
  const query = url.indexOf('?')

  if (query === -1) {
    return null
  }

  const code = new URLSearchParams(url.slice(query + 1)).get('exchange_code')

  return code === null || code === '' ? null : code
}
