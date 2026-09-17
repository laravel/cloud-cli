import { CloudError } from '../core/errors.js'
import { EXIT_CODES } from '../core/exit-codes.js'

type ValidationFields = Record<string, string[]>

/** A non-2xx response. Every one throws; nothing checks a status code by hand. */
export class CloudApiError extends CloudError {
  constructor(
    readonly status: number,
    message: string,
    options: { fields?: ValidationFields; body?: unknown } = {},
  ) {
    super(message, {
      code:
        status === 404
          ? 'resource_not_found'
          : status === 422
            ? 'validation_failed'
            : 'command_failed',
      exitCode: status === 422 ? EXIT_CODES.validation : EXIT_CODES.failure,
      ...(options.fields ? { fields: options.fields } : {}),
    })
    this.name = 'CloudApiError'
    this.body = options.body
  }

  readonly body: unknown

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
