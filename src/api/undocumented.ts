/**
 * Endpoints the vendored spec does not describe.
 *
 * They are real and in use — `/ip` backs `ip:addresses`, the two `cli/auth-sessions` routes back
 * `auth`, the two `code-executions` routes back `tinker`, and the `webhook-endpoints` routes back
 * `webhook-endpoint:*` — they are simply missing from
 * `openapi/cloud-api.json`. Declaring them here and
 * merging them into `paths` means a call still goes through the same client, the same headers and
 * the same error handling as everything else, and the hand-written shape sits in one place to be
 * deleted when the spec catches up.
 */

type Empty = { query?: never; header?: never; path?: never; cookie?: never }

/** Keyed by region: `{"us-east-2": {ipv4: [...], ipv6: [...]}}`. */
export type IpAddressesByRegion = Record<string, { ipv4: string[]; ipv6: string[] }>

/** What the exchange hands back: one token per organization the account can reach. */
export type CliAuthToken = { organization_name: string; token: string }

/**
 * What a code execution puts in `attributes`. Neither code-execution route is in the public spec,
 * so this is declared by hand.
 *
 * **There is no `code`.** The snippet you sent is not on the resource at all, so it cannot be
 * read back. `tinker` knows what it submitted and fills it in.
 */
export type CodeExecutionAttributes = {
  output: string | null
  status: string
  exit_code: number | null
  failure_reason: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string | null
}

export type CodeExecutionDocument = {
  data: { id: string; type: 'code_executions'; attributes?: CodeExecutionAttributes }
}

/**
 * The webhook routes and schemas are in the live spec but not yet in the vendored copy, which
 * can't simply be refreshed: the live one also drops the `/model-gateway/*` operations those
 * commands use. Everything from here to the end of the webhook routes below is copied from the
 * live `StoreWebhookEndpointRequest`, `UpdateWebhookEndpointRequest`, `WebhookEndpointResource`,
 * `WebhookDeliveryResource`, `WebhookEventType` and `WebhookDeliveryOutcome`. Delete it when the
 * vendored spec is refreshed.
 */

/** What an endpoint can subscribe to. `WebhookEventType` less `ping`, which only a test sends. */
export const webhookSubscribableEventValues = [
  'deployment.live',
  'deployment.succeeded',
  'deployment.failed',
  'deployment.post_deploy_failed',
] as const

export type WebhookSubscribableEvent = (typeof webhookSubscribableEventValues)[number]

export type WebhookEventType = WebhookSubscribableEvent | 'ping'

export type WebhookDeliveryOutcome = 'pending' | 'succeeded' | 'failed' | 'blocked'

export type StoreWebhookEndpointRequest = {
  /** HTTPS, resolving to a public address. At most 2048 characters. */
  url: string
  /** At least one, no repeats. */
  events: WebhookSubscribableEvent[]
  /** Defaults to `true`. */
  enabled?: boolean
}

export type UpdateWebhookEndpointRequest = {
  url?: string
  events?: WebhookSubscribableEvent[]
  enabled?: boolean
}

export type WebhookEndpointResource = {
  id: string
  type: 'webhook_endpoints'
  attributes?: {
    url: string
    /** Sent only by the create and by a rotation. */
    secret?: string
    events: WebhookEventType[]
    /** Cloud disables an endpoint that answers `410 Gone`. */
    enabled: boolean
    last_delivery_at: string | null
    /** Null until something has been delivered. */
    last_outcome: WebhookDeliveryOutcome | null
    created_at: string | null
  }
  relationships?: {
    subscribables?: { data: { id: string; type: string }[] }
  }
}

export type WebhookDeliveryResource = {
  id: string
  type: 'webhook_deliveries'
  attributes?: {
    /** `X-Cloud-Event-Id`, shared by every attempt at one event. */
    event_id: string
    event: WebhookEventType
    attempt: number
    outcome: WebhookDeliveryOutcome
    request: { url: string; headers: Record<string, string>; body: string }
    /** Null when the endpoint did not answer or the URL was blocked; `error` says which. */
    response: { status_code: number; headers: Record<string, string>; body: string | null } | null
    error: string | null
    duration_ms: number | null
    created_at: string | null
  }
}

type Paginated<R> = {
  data: R[]
  links?: { first?: string; last?: string; prev?: string; next?: string }
  meta?: { current_page?: number; last_page?: number; total?: number }
}

type JsonApiContent<Body> = {
  headers: Record<string, unknown>
  content: { 'application/vnd.api+json': Body }
}

/** A route's parameters: its path, and a query only where it takes one. */
type Params<Path, Query = never> = { query?: Query; header?: never; path: Path; cookie?: never }

type Paging = { page?: number; per_page?: number }

type ByEnvironment = { environment: string }

type ByWebhookEndpoint = { webhookEndpoint: string }

export type UndocumentedPaths = {
  '/cli/auth-sessions': {
    parameters: Empty
    get?: never
    put?: never
    post: {
      parameters: Empty
      requestBody: {
        content: {
          'application/json': {
            port: number
            code_challenge: string
            code_challenge_method: 'S256'
          }
        }
      }
      responses: {
        201: {
          headers: Record<string, unknown>
          // `state` is absent from a server that predates PKCE.
          content: { 'application/json': { redirect_url: string; state?: string } }
        }
      }
    }
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/cli/auth-sessions/exchange': {
    parameters: Empty
    get?: never
    put?: never
    post: {
      parameters: Empty
      requestBody: {
        content: { 'application/json': { exchange_code: string; code_verifier: string } }
      }
      responses: {
        200: {
          headers: Record<string, unknown>
          content: { 'application/json': { tokens: CliAuthToken[] } }
        }
      }
    }
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/environments/{environment}/code-executions': {
    parameters: Empty
    get?: never
    put?: never
    post: {
      parameters: { query?: never; header?: never; path: { environment: string }; cookie?: never }
      requestBody: { content: { 'application/json': { code: string } } }
      responses: {
        201: {
          headers: Record<string, unknown>
          content: { 'application/json': CodeExecutionDocument }
        }
      }
    }
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/code-executions/{codeExecution}': {
    parameters: Empty
    get: {
      parameters: {
        query?: never
        header?: never
        path: { codeExecution: string }
        cookie?: never
      }
      requestBody?: never
      responses: {
        200: {
          headers: Record<string, unknown>
          content: { 'application/json': CodeExecutionDocument }
        }
      }
    }
    put?: never
    post?: never
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/ip': {
    parameters: Empty
    get: {
      parameters: Empty
      requestBody?: never
      responses: {
        200: {
          headers: Record<string, unknown>
          content: { 'application/json': IpAddressesByRegion }
        }
      }
    }
    put?: never
    post?: never
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/environments/{environment}/webhook-endpoints': {
    parameters: Empty
    get: {
      parameters: Params<ByEnvironment, { include?: 'subscribables'[] } & Paging>
      requestBody?: never
      responses: { 200: JsonApiContent<Paginated<WebhookEndpointResource>> }
    }
    put?: never
    post: {
      parameters: Params<ByEnvironment>
      requestBody: { content: { 'application/json': StoreWebhookEndpointRequest } }
      responses: { 201: JsonApiContent<{ data: WebhookEndpointResource }> }
    }
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/webhook-endpoints/{webhookEndpoint}': {
    parameters: Empty
    get: {
      parameters: Params<ByWebhookEndpoint, { include?: 'subscribables'[] }>
      requestBody?: never
      responses: { 200: JsonApiContent<{ data: WebhookEndpointResource }> }
    }
    put?: never
    post?: never
    delete: {
      parameters: Params<ByWebhookEndpoint>
      requestBody?: never
      responses: { 204: { headers: Record<string, unknown>; content?: never } }
    }
    options?: never
    head?: never
    patch: {
      parameters: Params<ByWebhookEndpoint>
      requestBody?: { content: { 'application/json': UpdateWebhookEndpointRequest } }
      responses: { 200: JsonApiContent<{ data: WebhookEndpointResource }> }
    }
    trace?: never
  }
  '/webhook-endpoints/{webhookEndpoint}/test': {
    parameters: Empty
    get?: never
    put?: never
    post: {
      parameters: Params<ByWebhookEndpoint>
      requestBody?: never
      responses: { 201: JsonApiContent<{ data: WebhookDeliveryResource }> }
    }
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/webhook-endpoints/{webhookEndpoint}/deliveries': {
    parameters: Empty
    get: {
      parameters: Params<ByWebhookEndpoint, Paging>
      requestBody?: never
      responses: { 200: JsonApiContent<Paginated<WebhookDeliveryResource>> }
    }
    put?: never
    post?: never
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
  '/webhook-endpoints/{webhookEndpoint}/secret': {
    parameters: Empty
    get?: never
    put?: never
    post: {
      parameters: Params<ByWebhookEndpoint>
      requestBody?: never
      responses: { 200: JsonApiContent<{ data: WebhookEndpointResource }> }
    }
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
}
