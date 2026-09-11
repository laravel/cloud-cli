/** Laravel's `Str::start` — prepends the prefix unless the value already begins with it. */
export function startWith(value: string, prefix: string): string {
  return value.startsWith(prefix) ? value : `${prefix}${value}`
}
