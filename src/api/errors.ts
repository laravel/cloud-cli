import { CloudError } from '../core/errors.js'
import { EXIT_CODES } from '../core/exit-codes.js'

type ValidationFields = Record<string, string[]>

/** A non-2xx response. Mirrors Saloon's `AlwaysThrowOnErrors` behavior. */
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

/** Pulls `{errors: {field: [messages]}}` out of a 422 body when it's there. */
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

/** The most useful message the API gave us, falling back to the status line. */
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
