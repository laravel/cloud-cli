import { CliError } from '@laravel/nib/contract'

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

/** Cloud's errors: nib's, with `code` narrowed to the codes above. */
export class CloudError extends CliError<ErrorCode> {
  constructor(message: string, options: ConstructorParameters<typeof CliError<ErrorCode>>[1] = {}) {
    super(message, options)
    this.name = 'CloudError'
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
