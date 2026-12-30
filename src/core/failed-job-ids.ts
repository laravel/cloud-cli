/** A quoted shell list arrives as one argument, so whitespace separates IDs as well as commas. */
export const failedJobIdsFrom = (values: readonly unknown[]): string[] => [
  ...new Set(
    values
      .filter((value): value is string => typeof value === 'string')
      .flatMap((value) => value.split(/[\s,]+/))
      .filter((id) => id !== ''),
  ),
]
