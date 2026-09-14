/**
 * Endpoints the vendored spec does not describe.
 *
 * They are real and in use — `/ip` backs `ip:addresses`, and the two `cli/auth-sessions` routes
 * back `auth` — they are simply missing from `openapi/cloud-api.json`. Declaring them here and
 * merging them into `paths` means a call still goes through the same client, the same headers and
 * the same error handling as everything else, and the hand-written shape sits in one place to be
 * deleted when the spec catches up.
 */

type Empty = { query?: never; header?: never; path?: never; cookie?: never }

/** Keyed by region: `{"us-east-2": {ipv4: [...], ipv6: [...]}}`. */
export type IpAddressesByRegion = Record<string, { ipv4: string[]; ipv6: string[] }>

export type UndocumentedPaths = {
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
