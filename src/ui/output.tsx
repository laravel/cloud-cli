import { render, Text } from 'ink'
import type { DataListEntry } from './components/DataList.js'
import { DataList } from './components/DataList.js'
import { Gutter } from './components/Gutter.js'
import type { NoteType } from './components/Note.js'
import { Note } from './components/Note.js'
import { Spinner } from './components/Spinner.js'
import { ThemeBox } from './components/ThemeBox.js'
import { closeTimeline, isSuppressed, writeBlock } from './render.js'

/** Command-facing output helpers. Ports the globals in `app/helpers.php`. */

export function note(message: string, type: NoteType): void {
  writeBlock(<Note message={message} type={type} />)
}

export const intro = (message: string): void => note(message, 'intro')
export const success = (message: string): void => note(message, 'success')
export const info = (message: string): void => note(message, 'info')
export const warning = (message: string): void => note(message, 'warning')
export const error = (message: string): void => note(message, 'error')

/** Closes the timeline. Called at the end of every command. */
export function outro(message = ''): void {
  if (message !== '') {
    note(message, 'outro')
  }

  closeTimeline()
}

/** `answered()` — a resolved value shown so the choice the CLI made is visible. */
export function answered(label: string, value: string, info?: string): void {
  writeBlock(
    <Gutter symbol="success">
      <ThemeBox label={label} {...(info === undefined ? {} : { info })}>
        <Text>{value}</Text>
      </ThemeBox>
    </Gutter>,
  )
}

export function dataList(entries: readonly DataListEntry[]): void {
  writeBlock(<DataList entries={entries} />)
}

/**
 * `spin()` — mounts a live spinner for the duration of the work, then clears it so the next
 * block takes its place.
 */
export async function withSpinner<T>(label: string, work: () => Promise<T>): Promise<T> {
  if (isSuppressed() || !process.stdout.isTTY) {
    return work()
  }

  const instance = render(<Spinner label={label} />, { exitOnCtrlC: false })

  try {
    return await work()
  } finally {
    instance.clear()
    instance.unmount()
  }
}

export type { DataListEntry }
