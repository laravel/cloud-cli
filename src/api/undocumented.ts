/**
 * Endpoints the vendored spec does not describe.
 *
 * They are real and in use — `/ip` backs `ip:addresses`, the two `cli/auth-sessions` routes back
 * `auth`, and the two `code-executions` routes back `tinker` — they are simply missing from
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
}
