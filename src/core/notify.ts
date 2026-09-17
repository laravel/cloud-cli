import { execa } from 'execa'

/**
 * A desktop notification, so a deployment that ends while you are in another window says so.
 *
 * Shelling out, the way the clipboard does: each platform has its own tool and none is worth a
 * native dependency. Failure is silence — a machine with no notification daemon is not something
 * a deployment should stop for, and Windows has no equivalent the PHP reaches for either.
 */

const escape = (value: string): string =>
  `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

export async function notify(title: string, body: string, sound = 'Glass'): Promise<void> {
  if (process.platform === 'darwin') {
    await run('osascript', [
      '-e',
      `display notification ${escape(body)} with title ${escape(title)} sound name ${escape(sound)}`,
    ])

    return
  }

  if (process.platform !== 'linux') {
    return
  }

  if (await run('notify-send', [title, body])) {
    return
  }

  await run('kdialog', ['--passivepopup', `${title}: ${body}`, '5', '--title', title])
}

const run = async (command: string, args: readonly string[]): Promise<boolean> =>
  (await execa(command, args, { reject: false })).exitCode === 0
