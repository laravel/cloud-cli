import { describe, expect, it } from 'vite-plus/test'
import { dateTime } from '../../src/core/format.js'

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
