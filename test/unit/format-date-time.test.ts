import { describe, expect, it } from 'vite-plus/test'
import { dateTime, relativeTime, timestamp } from '../../src/core/format.js'

/**
 * The human form of every timestamp the CLI prints. `--json` is unaffected and keeps the ISO 8601
 * the API sent.
 */

describe('dateTime', () => {
  it('reads as a person would write it', () => {
    expect(dateTime('2026-09-16T08:49:12.000000Z')).toBe('2026-09-16 08:49:12 UTC')
  })

  it('stays in UTC wherever the machine is', () => {
    // The one field anyone types a moment into is UTC, so every field they read from must be too.
    const previous = process.env.TZ

    process.env.TZ = 'Asia/Tokyo'

    try {
      expect(dateTime('2026-09-16T23:30:00Z')).toBe('2026-09-16 23:30:00 UTC')
    } finally {
      process.env.TZ = previous
    }
  })

  it('passes null through so the list draws its own dim dash', () => {
    expect(dateTime(null)).toBeNull()
  })

  it('shows an unparseable value as it arrived', () => {
    expect(dateTime('whenever')).toBe('whenever')
  })

  it('pads every field, so the column stays a column', () => {
    expect(dateTime('2026-01-05T04:07:09Z')).toBe('2026-01-05 04:07:09 UTC')
  })
})

describe('relativeTime', () => {
  const now = new Date('2026-09-16T12:00:00Z')
  const ago = (iso: string) => relativeTime(new Date(iso), now)

  it('names the largest unit that fits', () => {
    expect(ago('2026-09-16T11:59:20Z')).toBe('just now')
    expect(ago('2026-09-16T11:59:00Z')).toBe('1 minute ago')
    expect(ago('2026-09-16T08:00:00Z')).toBe('4 hours ago')
    expect(ago('2026-09-14T12:00:00Z')).toBe('2 days ago')
    expect(ago('2026-08-16T12:00:00Z')).toBe('1 month ago')
  })

  it('counts years rather than piling up months', () => {
    // The picker's table stopped at months, which made a two-year-old bucket "24 months ago".
    expect(ago('2024-09-16T12:00:00Z')).toBe('2 years ago')
  })

  it('reads forwards for a moment still to come', () => {
    expect(ago('2026-09-16T12:30:00Z')).toBe('in 30 minutes')
  })
})

describe('timestamp', () => {
  const now = new Date('2026-09-16T12:00:00Z')

  it('trails the moment with how long ago it was', () => {
    expect(timestamp('2026-09-16T08:49:12Z', now)).toEqual([
      { value: '2026-09-16 08:49:12 UTC', suffix: '3 hours ago' },
    ])
  })

  it('is null when there is no moment, so the list draws its own dash', () => {
    expect(timestamp(null, now)).toBeNull()
  })

  it('leaves an unparseable value alone rather than dating it', () => {
    expect(timestamp('whenever', now)).toEqual([{ value: 'whenever' }])
  })
})
