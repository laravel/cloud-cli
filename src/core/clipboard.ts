import { execa } from 'execa'

/**
 * The PHP shells out to `pbcopy` unconditionally, so this silently does nothing anywhere but
 * macOS. The other platforms are one line each, so they are here.
 */

const COMMANDS: readonly (readonly string[])[] = [
  ['pbcopy'],
  ['wl-copy'],
  ['xclip', '-selection', 'clipboard'],
  ['xsel', '--clipboard', '--input'],
  ['clip.exe'],
]

/** True when something took it. A machine with no clipboard is not an error worth stopping for. */
export async function copyToClipboard(text: string): Promise<boolean> {
  for (const [command, ...args] of COMMANDS) {
    if (command === undefined) {
      continue
    }

    const result = await execa(command, args, { input: text, reject: false })

    if (result.exitCode === 0) {
      return true
    }
  }

  return false
}
