import { describe, expect, it } from 'vite-plus/test'
import { canonicalEditor, editorHref, editorUrl } from '../../src/core/editors.js'

describe('editors', () => {
  it('takes the names people actually type', () => {
    // What someone has in `$EDITOR` is the binary, and the table is keyed on the product.
    expect(canonicalEditor('code')).toBe('vscode')
    expect(canonicalEditor('subl')).toBe('sublime')
    expect(canonicalEditor('nvim')).toBe('neovim')
    expect(canonicalEditor('phpstorm')).toBe('phpstorm')
  })

  it('builds the URL the editor opens on', () => {
    expect(editorUrl(editorHref('code'), '/tmp/x/tinker.php', 3)).toBe(
      'vscode://file//tmp/x/tinker.php:3',
    )
    expect(editorUrl(editorHref('phpstorm'), '/tmp/x/tinker.php', 3)).toBe(
      'phpstorm://open?file=/tmp/x/tinker.php&line=3',
    )
    expect(editorUrl(editorHref('zed'), '/tmp/x/tinker.php', 3)).toBe(
      'zed://file//tmp/x/tinker.php:3',
    )
  })

  it('names what it will take rather than falling back to one', () => {
    expect(() => editorHref('notepad')).toThrow(/Unknown editor/)
    expect(() => editorHref('notepad')).toThrow(/vscode/)
  })
})
