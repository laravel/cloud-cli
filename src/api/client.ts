import type { Client, Middleware } from 'openapi-fetch'
import createClient from 'openapi-fetch'
import { UnreadableResponseError } from '../core/errors.js'
import { detectAgent } from '../services/agent-detector.js'
import { apiBaseUrl } from '../services/cloud.js'
import { terminal } from '../services/context.js'
import { CLI_VERSION } from '../version.js'
import { apiErrorMessage, CloudApiError, validationFields } from './errors.js'
import type { paths } from './schema.js'

export type CloudClient = Client<paths>

export type ClientOptions = {
  token: string
  baseUrl?: string
  /** Injected in tests. `openapi-fetch` calls this instead of global fetch. */
  fetch?: typeof globalThis.fetch
}

const JSON_API_CONTENT_TYPE = 'application/vnd.api+json'

/**
 * Guards against a non-empty, non-JSON body — an HTML error page from a proxy, say — reaching the
 * JSON:API mappers as `undefined`. Port of `Connector::boot`'s `failOnUnreadableBody` middleware.
 *
 * `openapi-fetch` only parses a body it believes is JSON, so without this a 200 carrying HTML
 * would surface as a successful response with no data.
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

/** Turns a non-2xx response into a thrown `CloudApiError`, as Saloon's AlwaysThrowOnErrors does. */
const throwOnError: Middleware = {
  async onResponse({ response }) {
    if (response.ok) {
      return response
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
    })
  },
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

  const client = createClient<paths>({
    baseUrl: options.baseUrl ?? apiBaseUrl(),
    headers,
    // JSON:API wants `?include=a,b,c`. The default would explode the array into repeated
    // parameters, which the API rejects with "must be a comma seperated list".
    querySerializer: { array: { style: 'form', explode: false } },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })

  // Order matters: the unreadable-body guard must see the response before anything tries to use it.
  client.use(throwOnError, failOnUnreadableBody)

  return client
}
