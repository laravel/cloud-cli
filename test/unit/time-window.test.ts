import { describe, expect, it } from 'vite-plus/test'
import { timeWindow } from '../../src/core/time-window.js'

const NOW = new Date('2026-09-16T12:00:00.000Z')

const hours = (window: { from: Date; to: Date }): number =>
  (window.to.getTime() - window.from.getTime()) / 3_600_000

describe('timeWindow', () => {
  it('goes back a day when nothing says otherwise', () => {
    expect(hours(timeWindow({}, NOW))).toBe(24)
  })

  it('adds the three amount flags together', () => {
    expect(hours(timeWindow({ days: 1, hours: 2, minutes: 30 }, NOW))).toBe(26.5)
  })

  it('takes a relative --from', () => {
    for (const [value, expected] of [
      ['30m', 0.5],
      ['2h', 2],
      ['3d', 72],
      ['1w', 168],
    ] as const) {
      expect(hours(timeWindow({ from: value }, NOW))).toBe(expected)
    }
  })

  it('counts a relative --from back from --to, not from now', () => {
    // The only reading that makes the pair useful: the two hours before the end of the window.
    const window = timeWindow({ from: '2h', to: '2026-09-16T06:00:00.000Z' }, NOW)

    expect(window.to.toISOString()).toBe('2026-09-16T06:00:00.000Z')
    expect(window.from.toISOString()).toBe('2026-09-16T04:00:00.000Z')
  })

  it('takes an absolute moment on either end', () => {
    const window = timeWindow({ from: '2026-09-15T00:00:00Z', to: '2026-09-16T00:00:00Z' }, NOW)

    expect(hours(window)).toBe(24)
  })

  it('refuses what Carbon used to guess at', () => {
    // `CarbonImmutable::parse()` took `2 hours ago`, `yesterday` and `last tuesday`. Nothing in
    // JS does, and resolving them to whatever `new Date()` makes of them would be worse.
    for (const value of ['2 hours ago', 'yesterday', 'last tuesday', '', 'soon']) {
      expect(() => timeWindow({ from: value }, NOW)).toThrow(/30m/)
    }
  })

  it('names the flag it could not read', () => {
    expect(() => timeWindow({ to: 'nonsense' }, NOW)).toThrow(/--to=nonsense/)
  })
})
