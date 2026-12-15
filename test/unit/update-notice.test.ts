import { describe, expect, it } from 'vite-plus/test'
import { needsCheck, newerToMention } from '../../src/core/update-notice.js'

const NOW = Date.UTC(2026, 11, 15, 12)
const HOUR = 60 * 60 * 1000

describe('newerToMention', () => {
  const check = { latest: '0.9.0', checkedAt: NOW - HOUR }

  it('names a newer version nobody has been told about', () => {
    expect(newerToMention(check, '0.8.14', null, NOW)).toBe('0.9.0')
  })

  it('stays quiet within a day of the last notice, and speaks again after', () => {
    expect(newerToMention(check, '0.8.14', NOW - 23 * HOUR, NOW)).toBeNull()
    expect(newerToMention(check, '0.8.14', NOW - 25 * HOUR, NOW)).toBe('0.9.0')
  })

  it('says nothing when up to date, ahead, or never checked', () => {
    expect(newerToMention(check, '0.9.0', null, NOW)).toBeNull()
    expect(newerToMention(check, '0.10.0', null, NOW)).toBeNull()
    expect(newerToMention(null, '0.8.14', null, NOW)).toBeNull()
  })
})

describe('needsCheck', () => {
  it('checks when there is no answer yet or the last is a day old', () => {
    expect(needsCheck(null, NOW)).toBe(true)
    expect(needsCheck({ latest: '0.9.0', checkedAt: NOW - 23 * HOUR }, NOW)).toBe(false)
    expect(needsCheck({ latest: '0.9.0', checkedAt: NOW - 24 * HOUR }, NOW)).toBe(true)
  })
})
