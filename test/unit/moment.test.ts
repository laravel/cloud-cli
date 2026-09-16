import { describe, expect, it } from 'vite-plus/test'
import {
  clamp,
  floorToMinute,
  movable,
  relative,
  segmentText,
  step,
  toDate,
  toMoment,
  withSegment,
} from '../../src/ui/moment.js'

/**
 * The parts of the date/time prompt a terminal is not needed for — which is all of the parts that
 * can be wrong. The component only moves a cursor and draws.
 */

/** Always `Z`: the prompt works in UTC, so a fixture without a zone would mean two things. */
const at = (iso: string) => toMoment(new Date(`${iso}Z`))

describe('moment', () => {
  it('keeps a short month short', () => {
    // 31 January, stepped to February. Rolling over would give 3 March.
    expect(step(at('2026-01-31T10:00'), 'month', 1)).toMatchObject({ month: 2, day: 28 })
    // A leap year has the extra day to give.
    expect(step(at('2024-01-31T10:00'), 'month', 1)).toMatchObject({ month: 2, day: 29 })
    // And stepping a leap day back a year lands on the 28th, not on 1 March.
    expect(step(at('2024-02-29T10:00'), 'year', -1)).toMatchObject({ month: 2, day: 28 })
  })

  it('wraps a field without carrying into the next', () => {
    // Midnight minus an hour is 23:00 on the same day: the day is the part you were sure about.
    expect(step(at('2026-09-15T00:30'), 'hour', -1)).toMatchObject({ day: 15, hour: 23 })
    expect(step(at('2026-12-15T00:30'), 'month', 1)).toMatchObject({ year: 2026, month: 1 })
  })

  it('pins a moment into the window', () => {
    const earliest = new Date('2026-09-08T00:00Z')
    const latest = new Date('2026-09-15T12:00Z')

    expect(clamp(at('2026-09-01T00:00'), earliest, latest)).toEqual(toMoment(earliest))
    expect(clamp(at('2026-09-20T00:00'), earliest, latest)).toEqual(toMoment(latest))
    expect(clamp(at('2026-09-10T09:00'), earliest, latest)).toEqual(at('2026-09-10T09:00'))
  })

  it('clamps the day when a typed month is shorter', () => {
    expect(withSegment(at('2026-01-31T10:00'), 'month', 2)).toMatchObject({ month: 2, day: 28 })
  })

  it('knows which fields the window can move through', () => {
    // Seconds on purpose: a real `new Date()` has them and the bounds are built from one.
    const now = new Date('2026-09-16T08:49:30Z')
    const window = (days: number) =>
      [floorToMinute(new Date(now.getTime() - days * 86_400_000)), floorToMinute(now)] as const
    const fields = (days: number) =>
      (['year', 'month', 'day', 'hour', 'minute'] as const).filter((segment) =>
        movable(toMoment(now), segment, ...window(days)),
      )

    // A step bigger than the window can only ever pin you to a boundary, which is what made `↓`
    // on the month jump a week and `↑` do nothing.
    expect(fields(7)).toEqual(['day', 'hour', 'minute'])
    // Exactly one day of history is a day you can step back through. The bounds carry seconds and
    // the moments do not, so without flooring this came out as hour-and-minute only.
    expect(fields(1)).toEqual(['day', 'hour', 'minute'])
    expect(fields(0.25)).toEqual(['hour', 'minute'])
    expect(fields(400)).toEqual(['year', 'month', 'day', 'hour', 'minute'])
  })

  it('is UTC, whatever the machine is set to', () => {
    const chosen = at('2026-09-14T14:13:00')

    // What the prompt shows is what the API is sent. Reading the fields back through the local
    // `Date` constructor — which is what the component used to do — shifts it by the offset.
    expect(toDate(chosen).toISOString()).toBe('2026-09-14T14:13:00.000Z')
    expect(segmentText(chosen, 'hour')).toBe('14')
  })

  it('says how long ago in the units a person would', () => {
    const now = new Date('2026-09-15T12:00:00Z')

    // Minute resolution: seconds are dropped on the way in, so anything inside the current
    // minute is "just now" and the minute before it is a minute ago.
    expect(relative(at('2026-09-15T12:00:40'), now)).toBe('just now')
    expect(relative(at('2026-09-15T11:59:50'), now)).toBe('1 minute ago')
    expect(relative(at('2026-09-15T11:56:00'), now)).toBe('4 minutes ago')
    expect(relative(at('2026-09-15T11:00:00'), now)).toBe('1 hour ago')
    expect(relative(at('2026-09-13T12:00:00'), now)).toBe('2 days ago')
    expect(relative(at('2026-09-15T12:30:00'), now)).toBe('in 30 minutes')
  })
})
