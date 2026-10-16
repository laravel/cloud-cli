import type { Client, Middleware } from 'openapi-fetch'
import createClient from 'openapi-fetch'
import { UnreadableResponseError } from '../core/errors.js'
import { detectAgent } from '@laravel/nib/core'
import { apiBaseUrl } from '../core/cloud.js'
import { terminal } from '../core/context.js'
import { CLI_VERSION } from '../version.js'
import { apiErrorMessage, CloudApiError, validationFields } from './errors.js'
import type { paths } from './schema.js'
import type { UndocumentedPaths } from './undocumented.js'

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

const throwOnError: Middleware = {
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

    throw new CloudApiError(response.status, apiErrorMessage(response.status, body), {
      ...(fields ? { fields } : {}),
      body,
      retryAfter: retryAfterSeconds(response.headers.get('retry-after')),
    })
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
    // JSON:API wants `?include=a,b,c`. The default would explode the array into repeated
    // parameters, which the API rejects with "must be a comma seperated list".
    querySerializer: { array: { style: 'form', explode: false } },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })

  // Order matters: the unreadable-body guard must see the response before anything tries to use it.
  client.use(throwOnError, failOnUnreadableBody)

  return client
}
