import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * A local stand-in for the Cloud API.
 *
 * Tests point the real client at this with `CLOUD_BASE_URL` rather than mocking `fetch`, so a run
 * goes through everything between the command and the wire: the bearer header, the JSON:API
 * content type, the non-JSON body guard, `redirect: 'manual'`, the error mapping and the model
 * layer. A mock would replace exactly the code most likely to break in a refactor.
 *
 * **It serves `/api/...`.** `apiBaseUrl()` is `${baseUrl()}/api`, so a stub that matches on
 * `/caches` alone answers nothing and every model comes back empty — blank names, null ids, and
 * crashes further down that look like real bugs. The prefix is stripped here once, so a route is
 * written the way the spec writes it.
 */

export type RecordedRequest = {
  method: string
  /** The spec's path, `/api` stripped and the query removed. */
  path: string
  query: URLSearchParams
  body: unknown
  headers: Record<string, string>
}

export type StubResponse = {
  status?: number
  body?: unknown
  /** For the redirect guard, which is the one case the body does not describe. */
  headers?: Record<string, string>
}

export type StubHandler = (request: RecordedRequest) => unknown

/**
 * `'GET /caches/{cache}'` → what to answer with. A handler returning anything that is not a
 * `{status, body}` shape is taken as the body of a 200, because that is the common case.
 */
export type StubRoutes = Record<string, unknown>

export type StubApi = {
  /** What `CLOUD_BASE_URL` is set to. The client appends `/api` itself. */
  baseUrl: string
  /** Every request that arrived, in order, matched or not. */
  requests: RecordedRequest[]
  /** The requests no route matched — a 404 in the run and a named failure in the assertion. */
  unmatched: RecordedRequest[]
  /** Requests to one route, for asserting on what a write sent. */
  to(route: string): RecordedRequest[]
  close(): Promise<void>
}

const matches = (pattern: string, path: string): boolean => {
  const expression = new RegExp(
    `^${pattern.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(/\\\{[^}]+\\\}/g, '[^/]+')}$`,
  )

  return expression.test(path)
}

const parameters = (route: string): number => route.split('{').length - 1

const isStubResponse = (value: unknown): value is StubResponse =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  ('status' in value || 'body' in value || 'headers' in value)

export async function stubApi(routes: StubRoutes): Promise<StubApi> {
  const requests: RecordedRequest[] = []
  const unmatched: RecordedRequest[] = []

  const server = createServer((incoming, outgoing) => {
    const chunks: Buffer[] = []

    incoming.on('data', (chunk: Buffer) => chunks.push(chunk))

    incoming.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const url = new URL(incoming.url ?? '/', 'http://stub')
      const path = url.pathname.replace(/^\/api/, '')

      const request: RecordedRequest = {
        method: incoming.method ?? 'GET',
        path,
        query: url.searchParams,
        body: raw === '' ? undefined : parse(raw),
        headers: Object.fromEntries(
          Object.entries(incoming.headers).map(([key, value]) => [key, String(value ?? '')]),
        ),
      }

      requests.push(request)

      // Fewest parameters first, as the API's router does: `/websocket-servers/types` is not a
      // cluster called `types`.
      const key = Object.keys(routes)
        .filter((candidate) => {
          const [method, pattern] = candidate.split(' ')

          return method === request.method && pattern !== undefined && matches(pattern, path)
        })
        .sort((a, b) => parameters(a) - parameters(b))[0]

      if (key === undefined) {
        unmatched.push(request)

        return respond(outgoing, 404, {
          message: `No stub route for ${request.method} ${path}`,
        })
      }

      const route = routes[key]
      const answer = typeof route === 'function' ? (route as StubHandler)(request) : route

      if (isStubResponse(answer)) {
        return respond(outgoing, answer.status ?? 200, answer.body, answer.headers)
      }

      return respond(outgoing, 200, answer)
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  const { port } = server.address() as AddressInfo

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    unmatched,
    to(route) {
      const [method, pattern] = route.split(' ')

      return requests.filter(
        (request) =>
          request.method === method && pattern !== undefined && matches(pattern, request.path),
      )
    },
    close: () => close(server),
  }
}

/** A body that is not JSON is a real answer too — the client's unreadable-body guard reads it. */
const parse = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function respond(
  outgoing: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const payload = typeof body === 'string' ? body : JSON.stringify(body ?? null)

  outgoing.writeHead(status, {
    'content-type': 'application/vnd.api+json',
    ...headers,
  })
  outgoing.end(payload)
}

const close = (server: Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.closeAllConnections()
    server.close((error) => (error === undefined ? resolve() : reject(error)))
  })
