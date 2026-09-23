import { CloudError } from './errors.js'

/**
 * The window `environment:logs` asks for.
 *
 * **No natural-language dates.** `yesterday`, `2 hours ago` and `last tuesday` are tempting and
 * the tail of that is owning a date-language parser, where every unrecognized spelling resolves
 * silently to something nobody meant.
 *
 * So: an absolute moment, or a relative shorthand — `30m`, `2h`, `3d`, `1w` — which covers what
 * anyone actually types and is unambiguous. Anything else is refused, with the list.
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

  // A day, when none of the three amounts was given.
  return new Date(to.getTime() - (back === 0 ? SECONDS.d : back) * 1000)
}

/**
 * A moment off a flag: a timestamp, or a relative shorthand counting back from `reference`.
 *
 * In a window that is the window's other end, not now: with `--to` given, `--from=2h` means the two
 * hours before `--to`, which is the only reading that makes the pair useful.
 */
export function moment(value: string, flag: string, reference: Date): Date {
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
