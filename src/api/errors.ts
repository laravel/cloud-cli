import { CloudError, type ErrorCode } from '../core/errors.js'
import { EXIT_CODES } from '@laravel/baton/core'

type ValidationFields = Record<string, string[]>

const codeFor = (status: number): ErrorCode =>
  status === 401
    ? 'auth_required'
    : status === 404
      ? 'resource_not_found'
      : status === 422
        ? 'validation_failed'
        : 'command_failed'

/** A non-2xx response. Every one throws; nothing checks a status code by hand. */
export class CloudApiError extends CloudError {
  constructor(
    readonly status: number,
    message: string,
    options: { fields?: ValidationFields; body?: unknown; retryAfter?: number | null } = {},
  ) {
    super(message, {
      code: codeFor(status),
      // A 401 is the token, wherever it surfaces: a bad `LARAVEL_CLOUD_TOKEN` never passes the
      // stored-token ladder that would otherwise have caught it.
      exitCode:
        status === 422
          ? EXIT_CODES.validation
          : status === 401
            ? EXIT_CODES.authRequired
            : EXIT_CODES.failure,
      ...(options.fields ? { fields: options.fields } : {}),
      // A 422 is the API refusing what was sent, which is what Baton's `form` asks again about.
      rejected: status === 422,
    })
    this.name = 'CloudApiError'
    this.body = options.body
    this.retryAfter = options.retryAfter ?? null
  }

  readonly body: unknown

  /** Seconds, from a rate-limited response's `Retry-After`. */
  readonly retryAfter: number | null

  get isValidation(): boolean {
    return this.status === 422
  }

  get isNotFound(): boolean {
    return this.status === 404
  }
}

/**
 * A fetch by id, where "no such thing" is an answer rather than a failure.
 *
 * Every resolver's `fetchOne` wants this and each had written it out: a try, a 404 check, a
 * rethrow. `resolve-bucket.ts` had already extracted it locally, which is the usual sign.
 */
export async function nullIfNotFound<T>(work: () => Promise<T | null>): Promise<T | null> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}

export function validationFields(body: unknown): ValidationFields | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }

  const errors = (body as { errors?: unknown }).errors

  if (typeof errors !== 'object' || errors === null || Array.isArray(errors)) {
    return undefined
  }

  const fields: ValidationFields = {}

  for (const [field, messages] of Object.entries(errors as Record<string, unknown>)) {
    if (Array.isArray(messages)) {
      fields[field] = messages.map(String)
    } else if (typeof messages === 'string') {
      fields[field] = [messages]
    }
  }

  return Object.keys(fields).length > 0 ? fields : undefined
}

export function apiErrorMessage(status: number, body: unknown): string {
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>

    if (typeof record.message === 'string' && record.message !== '') {
      return record.message
    }

    // JSON:API error documents: {errors: [{detail | title}]}
    if (Array.isArray(record.errors)) {
      const first = record.errors[0]

      if (typeof first === 'object' && first !== null) {
        const detail = (first as Record<string, unknown>).detail
        const title = (first as Record<string, unknown>).title

        if (typeof detail === 'string' && detail !== '') {
          return detail
        }

        if (typeof title === 'string' && title !== '') {
          return title
        }
      }
    }
  }

  return `Laravel Cloud returned HTTP ${status}.`
}
