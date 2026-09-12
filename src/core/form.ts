import { CloudApiError } from '../api/errors.js'
import type { Ui } from '../ui/headless.js'
import { CloudError, CommandExit } from './errors.js'
import { EXIT_CODES } from './exit-codes.js'
import { writeErrorJson } from './json-output.js'

/**
 * A command's inputs, and the loop that runs it again when the API rejects one of them.
 *
 * The whole point is that a command body reads top to bottom as a script and can be re-run whole.
 * Each field remembers what it resolved to, so a second attempt asks again only for what the API
 * complained about and everything else returns instantly. Port of `Support/Form.php` and
 * `Concerns/Validates.php`, but `field()` hands the value back rather than storing it under a
 * string key for a later `get()`.
 */

export type FieldSpec<T> = {
  /** The flag or argument this binds to. Defaults to the key with underscores as dashes. */
  flag?: string
  /** Asked when we are interactive and the value is missing or the API rejected it. */
  prompt: (current: T | undefined) => Promise<T>
  /**
   * Used headlessly when nothing was passed. May go and find one — the default region is whatever
   * the organisation already uses most. Only `undefined` means "no default": `false` and `0` are
   * real answers, so this is never tested for truthiness.
   */
  fallback?: () => T | undefined | Promise<T | undefined>
  /** Turns what a flag carried into the field's own type. */
  parse?: (raw: string) => T
}

export type Form = {
  /** Resolves one input, asking for it if that is what it takes. */
  field: <T>(key: string, spec: FieldSpec<T>) => Promise<T>
  /**
   * Registers a field that is never asked for, so a validation error can name it, and hands back
   * whatever its flag carried.
   */
  declare: (key: string, options?: { flag?: string }) => string | undefined
  /**
   * Runs `work` with every field it defines filed under `name`.
   *
   * A command that creates more than one resource — shipping an app also creates a database —
   * would otherwise share one `name` field between them, and the first would win.
   */
  scope: <T>(name: string, work: () => Promise<T>) => Promise<T>
  /** Runs the command body, and runs it again for as long as the API keeps rejecting it. */
  submit: <T>(work: () => Promise<T>) => Promise<T>
}

export type FormOptions = {
  flags: Record<string, unknown>
  args?: Record<string, unknown>
  interactive: boolean
  wantsJson: boolean
  ui: Ui
}

/** A runaway loop is a bug, not a user who needs more tries. */
const MAX_ATTEMPTS = 20

const flagFor = (key: string): string => key.replaceAll('_', '-')

/** Titles the field the way the API names it, so `root_directory` reads as `Root directory`. */
const titleCase = (field: string): string => {
  const words = field.replaceAll('_', ' ').replaceAll('.', ' ')

  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function createForm({ flags, args = {}, interactive, wantsJson, ui }: FormOptions): Form {
  const resolved = new Map<string, unknown>()
  /**
   * Keyed as the API names them, which is the unscoped key. A scoped field matches on its own
   * name too — a nested database's `database.name` is answering the API's `name` — which is what
   * lets a scoped resource be corrected at all.
   */
  const errors = new Map<string, string[]>()
  const fields = new Map<string, { flag: string; name: string; promptable: boolean }>()

  let prefix = ''

  const scopedKey = (key: string): string => (prefix === '' ? key : `${prefix}.${key}`)

  const given = (flag: string): string | undefined => {
    const value = flags[flag] ?? args[flag]

    if (typeof value === 'string') {
      return value
    }

    // oclif hands back booleans and numbers for typed flags; everything else is nothing given.
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value)
    }

    return undefined
  }

  function field<T>(key: string, spec: FieldSpec<T>): Promise<T> {
    const scoped = scopedKey(key)
    const flag = spec.flag ?? flagFor(key)

    fields.set(scoped, { flag, name: key, promptable: true })

    return resolve(scoped, key, flag, spec)
  }

  async function resolve<T>(
    scoped: string,
    name: string,
    flag: string,
    spec: FieldSpec<T>,
  ): Promise<T> {
    const rejected = errors.has(name)
    // A scoped field belongs to a nested resource, so the command's own flags are not its input.
    const passed = prefix === '' ? given(flag) : undefined
    const parse = spec.parse ?? ((raw: string) => raw as T)

    const current = resolved.has(scoped)
      ? (resolved.get(scoped) as T)
      : passed === undefined
        ? undefined
        : parse(passed)

    // Recorded even when it came straight off a flag, so a rejection can report what was sent.
    if (current !== undefined) {
      resolved.set(scoped, current)
    }

    if (current !== undefined && !rejected) {
      return current
    }

    if (interactive) {
      // Seeded with what was rejected, so a near-miss is corrected rather than retyped.
      const answer = await spec.prompt(current)

      resolved.set(scoped, answer)
      errors.delete(name)

      return answer
    }

    if (current !== undefined) {
      return current
    }

    const fallback = await spec.fallback?.()

    if (fallback !== undefined) {
      resolved.set(scoped, fallback)

      return fallback
    }

    throw new CloudError(`${flag} is required. Provide --${flag}.`, {
      exitCode: EXIT_CODES.validation,
      code: 'validation_failed',
    })
  }

  const declare = (key: string, options: { flag?: string } = {}): string | undefined => {
    const scoped = scopedKey(key)
    const flag = options.flag ?? flagFor(key)

    fields.set(scoped, { flag, name: key, promptable: false })

    const passed = prefix === '' ? given(flag) : undefined

    if (passed !== undefined) {
      resolved.set(scoped, passed)
    }

    return passed
  }

  async function scope<T>(name: string, work: () => Promise<T>): Promise<T> {
    const previous = prefix

    prefix = previous === '' ? name : `${previous}.${name}`

    try {
      return await work()
    } finally {
      prefix = previous
    }
  }

  /** The values behind the fields the API rejected, so a headless caller can see what it sent. */
  const rejectedValues = (): Record<string, unknown> => {
    const values: Record<string, unknown> = {}

    for (const [scoped, field] of fields) {
      if (errors.has(field.name) && resolved.has(scoped)) {
        values[field.name] = resolved.get(scoped)
      }
    }

    return values
  }

  /** Nobody is there to correct anything, so report what was wrong and stop. */
  const failIfHeadless = (): void => {
    if (errors.size === 0 || interactive) {
      return
    }

    const fields = Object.fromEntries(errors)
    const message = [...errors.entries()]
      .map(([key, messages]) => `${titleCase(key)}: ${messages.join(', ')}`)
      .join('\n')

    if (!wantsJson) {
      throw new CloudError(message, { code: 'validation_failed', exitCode: EXIT_CODES.validation })
    }

    writeErrorJson({
      message,
      code: 'validation_failed',
      fields,
      values: rejectedValues(),
    })

    throw new CommandExit(EXIT_CODES.validation)
  }

  /**
   * Stops when the same failure comes back and there is nothing left to change.
   *
   * An error the API does not tie to a field — a plan restriction, say — has no prompt to send
   * anyone back to, so retrying just replays the same request until the attempt limit runs out.
   */
  const stopIfStuck = (failure: string, previous: string | undefined): void => {
    if (!interactive || failure !== previous) {
      return
    }

    for (const field of fields.values()) {
      if (field.promptable && errors.has(field.name)) {
        return
      }
    }

    ui.error('Fix the error above, then run again.')

    throw new CommandExit(EXIT_CODES.validation)
  }

  /** Fills in the errors, says what went wrong, and returns a signature to compare attempts by. */
  const record = (failure: CloudApiError): string => {
    errors.clear()

    if (failure.fields === undefined) {
      ui.error(failure.message)

      return failure.message
    }

    for (const [key, messages] of Object.entries(failure.fields)) {
      ui.error(`${titleCase(key)}: ${messages.join(', ')}`)
      errors.set(key, messages)
    }

    return JSON.stringify(failure.fields)
  }

  async function submit<T>(work: () => Promise<T>): Promise<T> {
    let previous: string | undefined

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      failIfHeadless()

      try {
        const result = await work()

        errors.clear()

        return result
      } catch (error) {
        // Only a rejected value can be fixed by asking again. Everything else is ours to raise.
        if (!(error instanceof CloudApiError) || !error.isValidation) {
          throw error
        }

        const failure = record(error)

        stopIfStuck(failure, previous)
        previous = failure
      }
    }

    throw new CloudError(`Gave up after ${MAX_ATTEMPTS} attempts.`)
  }

  return { field, declare, scope, submit }
}
