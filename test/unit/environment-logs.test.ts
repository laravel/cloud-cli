import { describe, expect, it } from 'vite-plus/test'
import { since } from '../../src/core/environment-logs.js'
import type { EnvironmentLog } from '../../src/models/types.js'

const entry = (message: string, loggedAt: string): EnvironmentLog => ({
  message,
  level: 'info',
  type: 'application',
  loggedAt,
  data: { channel: 'production', context: null, extra: null },
})

describe('since', () => {
  it('starts at the newest entry shown, or at the window when nothing was', () => {
    const shown = [entry('a', '2026-11-02T10:00:00Z'), entry('b', '2026-11-02T10:00:05Z')]

    expect(since(shown, new Date('2026-11-02T11:00:00Z')).from()).toEqual(
      new Date('2026-11-02T10:00:05Z'),
    )
    expect(since([], new Date('2026-11-02T11:00:00Z')).from()).toEqual(
      new Date('2026-11-02T11:00:00Z'),
    )
  })

  it('drops what was shown in the boundary second and keeps what is new in it', () => {
    const seen = since([entry('b', '2026-11-02T10:00:05Z')], new Date())

    expect(
      seen
        .fresh([
          entry('b', '2026-11-02T10:00:05Z'),
          entry('c', '2026-11-02T10:00:05Z'),
          entry('d', '2026-11-02T10:00:09Z'),
        ])
        .map((log) => log.message),
    ).toEqual(['c', 'd'])

    expect(seen.from()).toEqual(new Date('2026-11-02T10:00:09Z'))
    expect(seen.fresh([entry('d', '2026-11-02T10:00:09Z')])).toEqual([])
  })

  it('remembers every entry shown in a second that spans polls', () => {
    const seen = since([entry('b', '2026-11-02T10:00:05Z')], new Date())

    seen.fresh([entry('b', '2026-11-02T10:00:05Z'), entry('c', '2026-11-02T10:00:05Z')])

    expect(
      seen
        .fresh([entry('b', '2026-11-02T10:00:05Z'), entry('c', '2026-11-02T10:00:05Z')])
        .map((log) => log.message),
    ).toEqual([])
  })
})
