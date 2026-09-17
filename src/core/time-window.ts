import { CloudError } from './errors.js'

/**
 * The window `environment:logs` asks for.
 *
 * **Carbon's permissive parsing does not survive the port, and should not.** The PHP runs
 * `CarbonImmutable::parse()` over `--from`, so `yesterday`, `2 hours ago` and `last tuesday` all
 * work — and so does anything else Carbon guesses at, silently. Nothing in JS parses that, and
 * reimplementing it would mean owning a natural-language date parser to keep four spellings
 * working.
 *
 * So: an absolute moment, or a relative shorthand — `30m`, `2h`, `3d`, `1w` — which covers what
 * anyone actually typed and is unambiguous. Anything else is refused with the list, rather than
 * quietly resolving to a time nobody meant.
 */

export type TimeWindow = { from: Date; to: Date }

const RELATIVE = /^(\d+)(m|h|d|w)$/i

const SECONDS = { m: 60, h: 3600, d: 86_400, w: 604_800 } as const

export type WindowOptions = {
  from?: string | undefined
  to?: string | undefined
  days?: number | undefined
  hours?: number | undefined
  minutes?: number | undefined
}

export function timeWindow(options: WindowOptions, now: Date = new Date()): TimeWindow {
  const to = options.to === undefined ? now : moment(options.to, 'to', now)

  return { from: windowStart(options, to), to }
}

function windowStart(options: WindowOptions, to: Date): Date {
  if (options.from !== undefined) {
    return moment(options.from, 'from', to)
  }

  const back =
    (options.days ?? 0) * SECONDS.d +
    (options.hours ?? 0) * SECONDS.h +
    (options.minutes ?? 0) * SECONDS.m

  // A day, which is what the PHP falls back to when none of the three was given.
  return new Date(to.getTime() - (back === 0 ? SECONDS.d : back) * 1000)
}

/**
 * A relative shorthand counts back from the window's other end, not from now: with
 * `--to` given, `--from=2h` means the two hours before `--to`, which is the only reading that
 * makes the pair useful.
 */
function moment(value: string, flag: string, reference: Date): Date {
  const relative = RELATIVE.exec(value.trim())

  if (relative !== null) {
    const amount = Number(relative[1])
    const unit = (relative[2] ?? 'h').toLowerCase() as keyof typeof SECONDS

    return new Date(reference.getTime() - amount * SECONDS[unit] * 1000)
  }

  const at = new Date(value)

  if (Number.isNaN(at.getTime())) {
    throw new CloudError(
      `Could not read \`--${flag}=${value}\`. Give a timestamp like \`2026-09-16T08:49:12Z\`, or how far back to go: \`30m\`, \`2h\`, \`3d\`, \`1w\`.`,
      { code: 'validation_failed' },
    )
  }

  return at
}
