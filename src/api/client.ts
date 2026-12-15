import type { Client, Middleware } from 'openapi-fetch'
import createClient from 'openapi-fetch'
import { UnreadableResponseError } from '../core/errors.js'
import { detectAgent } from '@laravel/baton/core'
import { API_TOKEN_ENV_VAR, apiBaseUrl, apiTokenFromEnvironment } from '../core/cloud.js'
import { terminal } from '../core/context.js'
import { CLI_VERSION } from '../version.js'
import { apiErrorMessage, CloudApiError, validationFields } from './errors.js'
import type { paths } from './schema.js'
import type { UndocumentedPaths } from './undocumented.js'
import { cloud } from '../core/laravel-cli.js'

/** The spec plus the handful of routes it leaves out; see `undocumented.ts`. */
export type CloudPaths = paths & UndocumentedPaths

export type CloudClient = Client<CloudPaths>

export type ClientOptions = {
  token: string
  baseUrl?: string
  /** Injected in tests. `openapi-fetch` calls this instead of global fetch. */
  fetch?: typeof globalThis.fetch
}

const JSON_API_CONTENT_TYPE = 'application/vnd.api+json'

/**
 * `openapi-fetch` only parses a body it believes is JSON, so without this a 200 carrying an HTML
 * error page from a proxy surfaces as a successful response with no data.
 */
const failOnUnreadableBody: Middleware = {
  async onResponse({ request, response }) {
    // A failed response is already on its way to becoming a CloudApiError.
    if (!response.ok) {
      return response
    }

    const body = (await response.clone().text()).trim()

    if (body === '') {
      return response
    }

    try {
      JSON.parse(body)
    } catch {
      throw new UnreadableResponseError(response.status, request.method, request.url, body)
    }

    return response
  },
}

/**
 * A redirect from an API is never something to follow. Cloud answers some requests with a 302 to
 * the web app — a repository the organization cannot reach, for one — and following it turns a
 * meaningful 302 into a 200 carrying a login page. Reported with the destination, which is the
 * only part that says anything.
 */
const REDIRECTED = 'Laravel Cloud redirected the request'

/**
 * A rejected token says what to do about it. The variable is named only when it supplied this
 * token: `auth:token --list` checks it beside the stored ones, so it being set proves nothing.
 */
function rejectedToken(reason: string, token: string): string {
  const fix =
    token === apiTokenFromEnvironment()
      ? `Check the token in ${API_TOKEN_ENV_VAR}, or unset it to use your stored tokens.`
      : `Run \`${cloud()} auth\` to sign in again, or \`${cloud()} auth:token --add --token=<token>\` to save a new token.`

  return `Laravel Cloud rejected your API token (${reason}). ${fix}`
}

const throwOnError = (token: string): Middleware => ({
  async onResponse({ response }) {
    if (response.ok) {
      return response
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')

      throw new CloudApiError(
        response.status,
        location === null ? `${REDIRECTED}.` : `${REDIRECTED} to ${location}.`,
        {},
      )
    }

    let body: unknown

    try {
      body = await response.clone().json()
    } catch {
      body = undefined
    }

    const fields = validationFields(body)

    const message = apiErrorMessage(response.status, body)

    throw new CloudApiError(
      response.status,
      response.status === 401 ? rejectedToken(message, token) : message,
      {
        ...(fields ? { fields } : {}),
        body,
        retryAfter: retryAfterSeconds(response.headers.get('retry-after')),
      },
    )
  },
})

/**
 * Cloud performs a POST or PATCH once per `Idempotency-Key` and replays the first successful
 * response for a repeat. Each request gets its own key: a form re-submits after a 422 with a
 * different body, and reusing a key with a different body is refused as `idempotency_key_reused`.
 */
const idempotencyKey: Middleware = {
  onRequest({ request }) {
    if (
      (request.method === 'POST' || request.method === 'PATCH') &&
      !request.headers.has('Idempotency-Key')
    ) {
      request.headers.set('Idempotency-Key', crypto.randomUUID())
    }

    return request
  },
}

/** The seconds form; an HTTP date reads as unknown. */
function retryAfterSeconds(header: string | null): number | null {
  const seconds = Number(header ?? '')

  return header === null || header.trim() === '' || !Number.isFinite(seconds) ? null : seconds
}

export function createCloudClient(options: ClientOptions): CloudClient {
  const headers: Record<string, string> = {
    Accept: JSON_API_CONTENT_TYPE,
    'Content-Type': JSON_API_CONTENT_TYPE,
    'X-Cloud-Cli-Version': CLI_VERSION,
  }

  if (options.token !== '') {
    headers.Authorization = `Bearer ${options.token}`
  }

  const detectedTerminal = terminal()

  if (detectedTerminal) {
    headers['X-Cloud-Cli-Terminal'] = detectedTerminal
  }

  const detectedAgent = detectAgent()

  if (detectedAgent) {
    headers['X-Cloud-Cli-Agent'] = detectedAgent
  }

  const client = createClient<CloudPaths>({
    baseUrl: options.baseUrl ?? apiBaseUrl(),
    headers,
    // Never chase a redirect: see `throwOnError`.
    redirect: 'manual',
    querySerializer: serializeQuery,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })

  // Order matters: the unreadable-body guard must see the response before anything tries to use it.
  client.use(idempotencyKey, throwOnError(options.token), failOnUnreadableBody)

  return client
}

/**
 * JSON:API wants `?include=a,b,c`; exploding that array into repeated parameters is rejected with
 * "must be a comma seperated list". A key spelled `name[]` is the other kind: Laravel reads each
 * repetition as one entry, and a joined value as a single entry with commas in it.
 */
function serializeQuery(query: Record<string, unknown>): string {
  const pairs: string[] = []

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) {
      continue
    }

    if (Array.isArray(value)) {
      const values = value.map((item) => encodeURIComponent(String(item)))

      pairs.push(
        ...(key.endsWith('[]')
          ? values.map((item) => `${key}=${item}`)
          : [`${key}=${values.join(',')}`]),
      )

      continue
    }

    // Every query parameter in the spec is a scalar or a list of them.
    pairs.push(`${key}=${encodeURIComponent(String(value as string | number | boolean))}`)
  }

  return pairs.join('&')
}
