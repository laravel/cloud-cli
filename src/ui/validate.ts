/**
 * Deciding whether an answer can be submitted, which every prompt does the same way and used to
 * do in six places.
 */

/** `true` for the stock message, a string to say something more useful, `false` to allow blank. */
export type RequiredOption = boolean | string

export type ValidatorOptions<T> = {
  required?: RequiredOption
  /**
   * What counts as no answer. It differs by prompt — blank text, no ticked options, a no — and
   * it is the only part of this that does.
   */
  blank: (value: T) => boolean
  /** Returns a message, or undefined when the value is fine. */
  validate?: ((value: T) => string | undefined) | undefined
  /** Applied first, so both checks see what will actually be submitted. */
  transform?: ((value: T) => T) | undefined
}

/** What a prompt says when it needs an answer and the caller gave no wording of its own. */
export const STOCK_REQUIRED = 'Required.'

/** Returns the message to show, or `''` when the value can be submitted. */
export function validator<T>({
  required = false,
  blank,
  validate,
  transform,
}: ValidatorOptions<T>): (value: T) => string {
  return (value) => {
    const candidate = transform ? transform(value) : value

    if (required !== false && blank(candidate)) {
      return typeof required === 'string' && required !== '' ? required : STOCK_REQUIRED
    }

    return validate?.(candidate) ?? ''
  }
}

export const blankText = (value: string): boolean => value.trim() === ''

export const blankList = (value: readonly unknown[]): boolean => value.length === 0

/** A `no` is the absence of an answer, so `required` on a confirm means "you must say yes". */
export const blankAnswer = (value: boolean): boolean => !value
