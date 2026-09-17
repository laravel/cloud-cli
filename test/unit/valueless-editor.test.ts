import { describe, expect, it } from 'vite-plus/test'
import { valuelessEditor } from '../../src/commands/tinker.js'

/**
 * oclif has no optional-valued flag: `--editor` with nothing after it is rejected before the
 * command sees it. A bare `--editor` is what people type, so the one unambiguous case is rewritten
 * into the spelling oclif does understand — and only that one.
 */
describe('valuelessEditor', () => {
  it('rewrites a bare --editor at the end of the line', () => {
    expect(valuelessEditor(['tinker', 'env-1', '--editor'])).toEqual([
      'tinker',
      'env-1',
      '--editor=',
    ])
  })

  it('rewrites one followed by another flag', () => {
    expect(valuelessEditor(['--editor', '--timeout=10'])).toEqual(['--editor=', '--timeout=10'])
    expect(valuelessEditor(['--editor', '-n'])).toEqual(['--editor=', '-n'])
  })

  it('leaves a named editor alone, in either spelling', () => {
    expect(valuelessEditor(['--editor=code'])).toEqual(['--editor=code'])
    expect(valuelessEditor(['--editor', 'code'])).toEqual(['--editor', 'code'])
  })

  it('leaves --editor followed by anything that is not a flag alone', () => {
    // `--editor env-1` reads as a value to the parser, and taking it for a bare flag would
    // silently ignore what was asked for — better a named editor nobody has, and an error saying
    // so, than an editor nobody asked for.
    expect(valuelessEditor(['tinker', '--editor', 'env-1'])).toEqual([
      'tinker',
      '--editor',
      'env-1',
    ])
  })

  it('touches nothing else', () => {
    const argv = ['tinker', 'env-1', '--code=User::count()', '--timeout=5']

    expect(valuelessEditor(argv)).toEqual(argv)
  })
})
