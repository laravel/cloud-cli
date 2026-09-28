import { Flags } from '@oclif/core'
import { DEFAULT_LIMIT } from '@laravel/nib/contract'

/** Every `*:list` takes these. */
export const listFlags = {
  limit: Flags.integer({
    description: `Most items to fetch. Default: ${DEFAULT_LIMIT}; 0 fetches all of them`,
    min: 0,
  }),
}

/** Zero is "no limit", which is what someone reaching for all twenty thousand means. */
export const limitFrom = (flag: number | undefined): number =>
  flag === undefined ? DEFAULT_LIMIT : flag === 0 ? Number.POSITIVE_INFINITY : flag

/**
 * Said when a list stopped at the limit with more behind it. The backticks are the human line's
 * only: on a JSON run this is a payload, and a payload is left alone.
 */
export function truncatedMessage(shown: number, total: number | null, code: boolean): string {
  const flag = (text: string) => (code ? `\`${text}\`` : text)
  // Grouped, because `20000` beside `1000` is a count nobody reads at a glance.
  const count = (n: number) => n.toLocaleString('en-US')
  const of = total === null ? '' : ` of ${count(total)}`

  return `Showing the first ${count(shown)}${of}. Pass ${flag('--limit')} to fetch more, or ${flag('--limit=0')} for all of them.`
}
