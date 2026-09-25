import { CloudError } from './errors.js'

/**
 * Opening a file in the editor someone already uses.
 *
 * Every editor here registers a URL scheme, so opening one is `openUrl` and nothing more — no
 * subprocess, no `$EDITOR` handoff, no suspending the terminal. The list is the same one Laravel's
 * own dump handler carries, which is where anyone adding to it should look first.
 */

export const EDITOR_HREFS: Record<string, string> = {
  antigravity: 'antigravity://file/{file}:{line}',
  atom: 'atom://core/open/file?filename={file}&line={line}',
  cursor: 'cursor://file/{file}:{line}',
  emacs: 'emacs://open?url=file://{file}&line={line}',
  fleet: 'fleet://open?file={file}&line={line}',
  idea: 'idea://open?file={file}&line={line}',
  kiro: 'kiro://file/{file}:{line}',
  macvim: 'mvim://open/?url=file://{file}&line={line}',
  neovim: 'nvim://open?url=file://{file}&line={line}',
  netbeans: 'netbeans://open/?f={file}:{line}',
  nova: 'nova://core/open/file?filename={file}&line={line}',
  phpstorm: 'phpstorm://open?file={file}&line={line}',
  sublime: 'subl://open?url=file://{file}&line={line}',
  textmate: 'txmt://open?url=file://{file}&line={line}',
  trae: 'trae://file/{file}:{line}',
  vscode: 'vscode://file/{file}:{line}',
  'vscode-insiders': 'vscode-insiders://file/{file}:{line}',
  'vscode-insiders-remote': 'vscode-insiders://vscode-remote/{file}:{line}',
  'vscode-remote': 'vscode://vscode-remote/{file}:{line}',
  vscodium: 'vscodium://file/{file}:{line}',
  windsurf: 'windsurf://file/{file}:{line}',
  xdebug: 'xdebug://{file}@{line}',
  zed: 'zed://file/{file}:{line}',
}

/** What people type, or what `$EDITOR` holds, against what the table is keyed on. */
const SPELLINGS: Record<string, string> = {
  code: 'vscode',
  subl: 'sublime',
  nvim: 'neovim',
  vi: 'vim',
  codium: 'vscodium',
}

export const EDITOR_NAMES = Object.keys(EDITOR_HREFS)

/** The name the table uses, or the name as given when it already is one. */
export const canonicalEditor = (name: string): string => SPELLINGS[name] ?? name

export function editorHref(name: string): string {
  const href = EDITOR_HREFS[canonicalEditor(name)]

  if (href === undefined) {
    throw new CloudError(`Unknown editor \`${name}\`. Try one of: ${EDITOR_NAMES.join(', ')}.`, {
      code: 'validation_failed',
    })
  }

  return href
}

export const editorUrl = (href: string, file: string, line: number): string =>
  href.replaceAll('{file}', file).replaceAll('{line}', String(line))

/** `$VISUAL` first, the way every other tool reads it. */
export const editorFromEnvironment = (): string | undefined =>
  process.env.VISUAL === undefined || process.env.VISUAL === ''
    ? process.env.EDITOR === undefined || process.env.EDITOR === ''
      ? undefined
      : process.env.EDITOR
    : process.env.VISUAL
