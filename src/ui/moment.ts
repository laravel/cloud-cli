/**
 * The arithmetic behind the date/time prompt, kept out of the component so it can be tested
 * without a terminal.
 *
 * **UTC, and labelled as such.** Every timestamp this CLI prints is UTC — Cloud runs in it, so
 * that is what `created_at`, `started_at` and `failed_at` all arrive as, and they are printed
 * unconverted. Showing local time here would mean the one field you *type* a timestamp into
 * disagreed with every field you *read* one from, which is how you restore to the wrong hour after
 * copying a time out of `command:get`.
 *
 * Minute resolution — seconds are dropped on the way in. Nobody restores to a particular second,
 * and two more fields to arrow through would cost more than they are worth.
 *
 * A moment is five fields rather than a `Date`, because that is how it is edited: the cursor sits
 * on one of them and up/down changes only that one. Rolling February 29th back a year has to give
 * February 28th, not March 1st, which is what `Date`'s own arithmetic would do.
 */

export const SEGMENTS = ['year', 'month', 'day', 'hour', 'minute'] as const

export type Segment = (typeof SEGMENTS)[number]

export type Moment = Record<Segment, number>

/** How many characters each field takes, which is also how many digits may be typed into it. */
export const WIDTHS: Record<Segment, number> = { year: 4, month: 2, day: 2, hour: 2, minute: 2 }

const daysIn = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate()

export const toMoment = (date: Date): Moment => ({
  year: date.getUTCFullYear(),
  month: date.getUTCMonth() + 1,
  day: date.getUTCDate(),
  hour: date.getUTCHours(),
  minute: date.getUTCMinutes(),
})

export const toDate = (moment: Moment): Date =>
  new Date(Date.UTC(moment.year, moment.month - 1, moment.day, moment.hour, moment.minute))

/** Clamped rather than rolled over: the day settles onto the last of a short month. */
export function withSegment(moment: Moment, segment: Segment, value: number): Moment {
  const next = { ...moment, [segment]: value }

  return { ...next, day: Math.min(next.day, daysIn(next.year, next.month)) }
}

const BOUNDS: Record<Segment, (moment: Moment) => [number, number]> = {
  year: () => [1970, 9999],
  month: () => [1, 12],
  day: (moment) => [1, daysIn(moment.year, moment.month)],
  hour: () => [0, 23],
  minute: () => [0, 59],
}

/**
 * Steps one field, wrapping within itself without carrying into the next.
 *
 * Carrying would be a nice touch and a trap: nudging the hour past midnight while the cursor is on
 * the hour would silently move the day, and on a restore the day is the part you were sure about.
 */
export function step(moment: Moment, segment: Segment, delta: number): Moment {
  const [min, max] = BOUNDS[segment](moment)
  const span = max - min + 1
  const value = min + ((((moment[segment] - min + delta) % span) + span) % span)

  return withSegment(moment, segment, value)
}

/**
 * Dropped to the start of its minute, which is the resolution everything here works at.
 *
 * The bounds arrive from `new Date()` and carry seconds; the moments never do. Comparing the two
 * directly makes a window of exactly one day look like slightly less than one, so stepping the day
 * back lands a few seconds outside it and the field goes dim with a whole day of history sitting
 * there. Both ends are floored, which can widen the window by under a minute — immaterial next to
 * `retention_days` being an approximation of the real bound in the first place.
 */
export const floorToMinute = (date: Date): Date => toDate(toMoment(date))

const within = (moment: Moment, earliest: Date, latest: Date): boolean => {
  const at = toDate(moment).getTime()

  return at >= earliest.getTime() && at <= latest.getTime()
}

/**
 * Whether stepping this field can land somewhere else inside the window.
 *
 * With a week of history, a year or a month is bigger than the whole window: stepping either one
 * always lands outside and is pinned to a boundary, so `↓` on the month jumps seven days and `↑`
 * appears to do nothing at all. Fields that cannot move are skipped by the cursor and drawn dim,
 * so the control shows what it is able to change rather than looking broken.
 */
export const movable = (moment: Moment, segment: Segment, earliest: Date, latest: Date): boolean =>
  [1, -1].some((delta) => within(step(moment, segment, delta), earliest, latest))

/** Pinned into the window, keeping whichever end it fell outside. */
export function clamp(moment: Moment, earliest: Date, latest: Date): Moment {
  const at = toDate(moment).getTime()

  if (at < earliest.getTime()) {
    return toMoment(earliest)
  }

  return at > latest.getTime() ? toMoment(latest) : moment
}

const pad = (value: number, width: number): string => String(value).padStart(width, '0')

export const segmentText = (moment: Moment, segment: Segment): string =>
  pad(moment[segment], WIDTHS[segment])

/** `2026-09-15 14:30 UTC`, in the pieces the cursor moves between. The zone is not one of them. */
export const pieces = (moment: Moment): { segment: Segment; text: string; after: string }[] => [
  { segment: 'year', text: segmentText(moment, 'year'), after: '-' },
  { segment: 'month', text: segmentText(moment, 'month'), after: '-' },
  { segment: 'day', text: segmentText(moment, 'day'), after: ' ' },
  { segment: 'hour', text: segmentText(moment, 'hour'), after: ':' },
  { segment: 'minute', text: segmentText(moment, 'minute'), after: ' UTC' },
]

const UNITS: [limit: number, size: number, name: string][] = [
  [60, 1, 'second'],
  [3600, 60, 'minute'],
  [86_400, 3600, 'hour'],
  [2_592_000, 86_400, 'day'],
]

/**
 * `4 minutes ago`, which is how anyone restoring a database actually thinks about the time they
 * want — the timestamp is just how it has to be spelled.
 */
export function relative(moment: Moment, now: Date): string {
  // Both floored to the minute: the moment has no seconds, so comparing it against a `now` that
  // does would open the prompt on "now" and call it 55 seconds ago.
  const seconds = Math.round((toDate(toMoment(now)).getTime() - toDate(moment).getTime()) / 1000)
  const magnitude = Math.abs(seconds)

  if (magnitude < 45) {
    return 'just now'
  }

  const [, size, name] = UNITS.find(([limit]) => magnitude < limit) ?? [0, 2_592_000, 'month']
  const count = Math.round(magnitude / size)
  const plural = count === 1 ? name : `${name}s`

  return seconds < 0 ? `in ${count} ${plural}` : `${count} ${plural} ago`
}

/** ISO 8601 in UTC, which is what the API takes. */
export const toIso = (moment: Moment): string => toDate(moment).toISOString()
