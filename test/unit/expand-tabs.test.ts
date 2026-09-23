import { describe, expect, it } from 'vite-plus/test'
import { expandTabs } from '../../src/ui/wrap.js'

describe('expandTabs', () => {
  it('pads to the next stop, counted from the start of the line', () => {
    expect(expandTabs('\t- a')).toBe('    - a')
    expect(expandTabs('ab\tc')).toBe('ab  c')
    expect(expandTabs('abcd\te')).toBe('abcd    e')
  })

  it('restarts the count on every line', () => {
    expect(expandTabs('abc\n\tx')).toBe('abc\n    x')
  })

  it('counts a wide character as the columns it takes', () => {
    expect(expandTabs('日\tx')).toBe('日  x')
  })
})
