/**
 * The API's own rules for an application's name and slug (`UpdateApplicationRequest`), checked as
 * they are typed. A stricter copy refuses names Cloud would take, so keep these in step with the
 * spec; `test/unit/application-name.test.ts` holds them to its pattern.
 */
const NAME_PATTERN = /^[\p{Script=Latin}0-9 _.,'\-&()!#+:@]+$/u

export function validateApplicationName(value: string): string | undefined {
  if (value.length < 2 || value.length > 40) {
    return 'Name must be 2 to 40 characters.'
  }

  return NAME_PATTERN.test(value)
    ? undefined
    : "Name must contain only letters, numbers, spaces, and: _ . , ' - & ( ) ! # + : @"
}

export const validateApplicationSlug = (value: string): string | undefined =>
  value.length < 2 || value.length > 63 ? 'Slug must be 2 to 63 characters.' : undefined
