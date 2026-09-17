import { mkdtemp, readFile, readdir, readlink, realpath, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'

/**
 * The scratch file `tinker --editor` writes into.
 *
 * Every save runs the code, and closing the file ends the session. Both are worked out by watching
 * the file rather than by talking to the editor, because an editor opened through a URL scheme
 * tells us nothing afterwards.
 *
 * The windows below are tuned, not derived. Whether an editor holds an open descriptor is a
 * per-editor question nothing here can answer from first principles, so treat the numbers as
 * measurements rather than reasoning, and re-measure before changing them.
 */

const OPENING_MS = 500
const POLL_MS = 100

/** A save inside this window keeps the session alive even when nothing holds the file open. */
const RECENT_SAVE_MS = 2000

export const STARTER = '<?php \n\n'

/** The line the editor is asked to put the cursor on: under the opening tag and a blank line. */
export const STARTER_LINE = 3

export type Saved = { state: 'saved'; code: string } | { state: 'closed' } | { state: 'gone' }

export async function createTinkerFile(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'laravel-cloud-tinker-'))
  const path = join(directory, 'tinker.php')

  await writeFile(path, STARTER, 'utf8')

  return path
}

/** Resolves when the file is next written, or when it is closed or deleted. */
export async function waitForSave(path: string, since: number): Promise<Saved> {
  // The editor has not opened it yet on the first pass, and an open can touch the file.
  await sleep(OPENING_MS)

  for (;;) {
    const modified = await modifiedAt(path)

    if (modified === null) {
      return { state: 'gone' }
    }

    if (modified !== since) {
      return { state: 'saved', code: await readFile(path, 'utf8') }
    }

    if (!(await isOpen(path)) && Date.now() - modified >= RECENT_SAVE_MS) {
      return { state: 'closed' }
    }

    await sleep(POLL_MS)
  }
}

export async function modifiedAt(path: string): Promise<number | null> {
  try {
    return (await stat(path)).mtimeMs
  } catch {
    return null
  }
}

/**
 * Whether anything holds the file open.
 *
 * Windows has no equivalent worth shelling out for, so there it is always taken as open and only
 * deleting the file ends the session.
 */
async function isOpen(path: string): Promise<boolean> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') {
    return true
  }

  const result = await execa('lsof', [path], { reject: false })

  if (result.exitCode === 0 && result.stdout !== '') {
    return true
  }

  return process.platform === 'linux' ? isOpenViaProc(path) : false
}

/** For a Linux box with no `lsof`, which is most containers. */
async function isOpenViaProc(path: string): Promise<boolean> {
  const target = await realpath(path).catch(() => null)

  if (target === null) {
    return false
  }

  const processes = await readdir('/proc').catch(() => null)

  // No `/proc` to read means no answer, and "no answer" must not read as "closed" — that would
  // end the session the moment the editor opened.
  if (processes === null) {
    return true
  }

  for (const id of processes) {
    if (!/^\d+$/.test(id)) {
      continue
    }

    const directory = `/proc/${id}/fd`
    const descriptors = await readdir(directory).catch(() => null)

    if (descriptors === null) {
      continue
    }

    for (const descriptor of descriptors) {
      const held = await readlink(join(directory, descriptor)).catch(() => null)

      if (
        held !== null &&
        held.startsWith('/') &&
        (await realpath(held).catch(() => null)) === target
      ) {
        return true
      }
    }
  }

  return false
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
