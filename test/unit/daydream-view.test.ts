import { KEY, renderView } from '@laravel/baton/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { Cloud } from '../../src/core/daydream.js'
import { daydream } from '../../src/ui/views/daydream.js'

// Rain is told apart by its color, and ansis reads this once on import, so it must be set before
// Baton loads. Without it, a run with no terminal (or with NO_COLOR) draws no blue and sees no rain.
vi.hoisted(() => {
  process.env.FORCE_COLOR = '1'
})

const CLOUD: Cloud = {
  environmentId: 'env-1',
  application: 'store',
  environment: 'production',
  weather: 'clear',
  size: 1,
}

const LABEL = 'store · production'

const open = () =>
  renderView(daydream({ initial: [CLOUD], read: () => Promise.resolve([CLOUD]) }), {
    columns: 120,
  })

/** The clock runs on `setInterval`, so a tick is 100ms of fake time. */
const ticks = async (count: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(count * 100)
}

/** Where the cloud's label is, which moves with the cloud. */
const labelAt = (frame: string): number => {
  const row = frame.split('\n').find((line) => line.includes(LABEL))

  return row === undefined ? -1 : row.indexOf(LABEL)
}

/** Rain is the only thing drawn blue; its `/` also appears in the outlines and the windmill. */
const BLUE = '\u001B[34m'

const raindrops = (raw: string): number =>
  raw
    .split(BLUE)
    .slice(1)
    .reduce((sum, run) => sum + (run.split('\u001B')[0] ?? '').replaceAll(' ', '').length, 0)

describe('daydream keys', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    // Noon, so the sky opens in daytime wherever the test runs.
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('ignores other keys and wakes on q', async () => {
    const view = open()

    await view.press('x', KEY.enter)
    expect(view.result()).toBeUndefined()

    await view.press('q')
    expect(view.result()).toEqual({ answered: undefined })
  })

  it('lists the keys on a row of their own, below the hills', async () => {
    const view = open()

    await ticks(150)

    const lines = view.frame().split('\n')

    expect(lines.at(-1)?.trim()).toBe('space for wind · r for rain · n for night · q to wake')
    expect(lines.at(-2)).toMatch(/_/)
    view.stop()
  })

  it('wakes on escape', async () => {
    const view = open()

    await view.press(KEY.escape)
    expect(view.result()).toEqual({ answered: undefined })
  })

  it('turns day to night and back on n', async () => {
    const view = open()

    await ticks(1)
    expect(view.frame()).toContain('(O)')

    await view.press('n')
    await ticks(1)
    expect(view.frame()).not.toContain('(O)')
    expect(view.frame()).toContain('(  (')

    await view.press('n')
    await ticks(1)
    expect(view.frame()).toContain('(O)')
    view.stop()
  })

  it('rains over a clear cloud on r, then stops', async () => {
    const view = open()

    await ticks(5)

    const dry = raindrops(view.raw())

    await view.press('r')
    await ticks(10)
    expect(raindrops(view.raw())).toBeGreaterThan(dry)

    await ticks(60)
    expect(raindrops(view.raw())).toBe(dry)
    view.stop()
  })

  it('blows the clouds along faster on space', async () => {
    const calm = open()
    const windy = open()

    await ticks(1)

    const from = labelAt(calm.frame())

    expect(labelAt(windy.frame())).toBe(from)

    await windy.press(' ')
    await ticks(30)

    const breeze = from - labelAt(calm.frame())
    const gust = from - labelAt(windy.frame())

    expect(breeze).toBeGreaterThanOrEqual(0)
    expect(gust).toBeGreaterThan(breeze * 2)
    calm.stop()
    windy.stop()
  })
})
