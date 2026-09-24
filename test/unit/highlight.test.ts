import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from 'vite-plus/test'
import { highlight } from '../../src/ui/highlight.js'

// highlight.js answers in HTML; what comes back must be the code itself, escapes decoded.
describe('highlight', () => {
  it('gives back exactly the code it was handed, once the color is gone', () => {
    const code = [
      '$user = User::where(\'email\', "a&b@<x>.test")->first();',
      '/* spans',
      '   two lines */',
      'fn () => $x < 2 && $y > 1;',
      'echo <<<EOT',
      'heredoc & "quotes"',
      'EOT;',
    ].join('\n')

    expect(stripVTControlCharacters(highlight(code, 'php'))).toBe(code)
  })
})
