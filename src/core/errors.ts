import { EXIT_CODES } from '@laravel/nib/contract'

/**
 * A stable machine-readable error identifier. Callers can branch on `code` instead of matching
 * message text — the messages themselves stay as they are today.
 */
export type ErrorCode =
  | 'command_failed'
  | 'force_required'
  | 'resource_not_found'
  | 'auth_required'
  | 'validation_failed'
  | 'unreadable_response'
  | 'unknown_field'
  /** A walk reached `CEILING` in `listing.ts` with more behind it. */
  | 'too_many_results'
  /** A flag or argument oclif's parser refused: unknown, missing, or a value it cannot take. */
  | 'invalid_usage'

export class CommandExit extends Error {
  constructor(
    readonly exitCode: number,
    message = '',
  ) {
    super(message)
    this.name = 'CommandExit'
  }
}

export class CloudError extends Error {
  readonly code: ErrorCode
  readonly exitCode: number
  readonly fields: Record<string, string[]> | undefined
  /**
   * How it is drawn, which is not the same question as how it exits.
   *
   * "No snapshots found" is an empty state, not a failure: nothing went wrong, there simply are
   * none, and `database-snapshot:list` already says it with a `▲`. The command still exits
   * non-zero, because it could not do what was asked — the glyph follows the situation, the exit
   * code follows the outcome.
   */
  readonly tone: 'error' | 'warning'

  constructor(
    message: string,
    options: {
      code?: ErrorCode
      exitCode?: number
      fields?: Record<string, string[]>
      cause?: unknown
      tone?: 'error' | 'warning'
    } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'CloudError'
    this.code = options.code ?? 'command_failed'
    this.exitCode = options.exitCode ?? EXIT_CODES.failure
    this.fields = options.fields
    this.tone = options.tone ?? 'error'
  }
}

/**
 * The body came back non-empty and non-JSON — an HTML error page from a proxy, typically. The
 * message carries the start of it, because that first line is usually the only part worth reading.
 */
export class UnreadableResponseError extends CloudError {
  constructor(status: number, method: string, url: string, body: string) {
    super(
      `Laravel Cloud sent back a response we could not read: HTTP ${status} from ${method} ${url}. The body started with: ${squishAndLimit(body, 80)}`,
      { code: 'unreadable_response' },
    )
    this.name = 'UnreadableResponseError'
  }
}

export function squishAndLimit(value: string, limit: number): string {
  const squished = value.replace(/\s+/g, ' ').trim()

  return squished.length <= limit ? squished : `${squished.slice(0, limit)}...`
}
