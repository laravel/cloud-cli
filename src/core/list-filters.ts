import { Flags } from '@oclif/core'
import { CloudError } from './errors.js'

/**
 * Filter flags on `*:list` commands. A closed set comes from the spec's `*Values` array, so a typo
 * is refused before it costs a request: the API answers an unknown value with an empty list, which
 * reads as "nothing found".
 */

export const filterFlag = (thing: string, values?: readonly string[]) =>
  Flags.string({
    description:
      values === undefined ? `Filter by ${thing}` : `Filter by ${thing} (${values.join(', ')})`,
  })

/**
 * Blank comes back `undefined`, because the API filters on an empty value and returns nothing.
 * Given the closed set, the answer is narrowed to it, so a query parameter the spec types as an
 * enum takes it without a cast.
 */
export function filterValue<T extends string>(
  flag: string,
  value: string | undefined,
  values: readonly T[],
): T | undefined
export function filterValue(flag: string, value: string | undefined): string | undefined
export function filterValue(
  flag: string,
  value: string | undefined,
  values?: readonly string[],
): string | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined
  }

  if (values === undefined) {
    return value
  }

  const match = values.find((candidate) => candidate === value)

  if (match === undefined) {
    throw new CloudError(`Unknown --${flag} [${value}]. Use one of: ${values.join(', ')}.`, {
      code: 'invalid_usage',
    })
  }

  return match
}
