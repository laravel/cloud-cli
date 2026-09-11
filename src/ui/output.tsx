import { render, renderToString, Text } from 'ink'
import type { ReactNode } from 'react'
import type { DataListEntry } from './components/DataList.js'
import { DataList } from './components/DataList.js'
import type { DataTableRow } from './components/DataTable.js'
import { DataTable } from './components/DataTable.js'
import { Gutter } from './components/Gutter.js'
import type { NoteType } from './components/Note.js'
import { Note } from './components/Note.js'
import { Spinner } from './components/Spinner.js'
import { TitledBox } from './components/TitledBox.js'
import { glyph, RAIL_COLOR } from './glyphs.js'

/**
 * The only place human output reaches the terminal.
 *
 * Nothing else may write to stdout for humans — one door is what lets a mounted Ink view take over
 * the terminal safely. JSON runs never reach here at all; `CloudCommand.ui()` hands back the
 * no-op surface instead.
 *
 * One-shot blocks go through `renderToString`, so a static command never mounts a reconciler.
 * Blocks are separated by a bare rail line; the first opens the timeline with the top cap, and
 * `outro` closes it.
 */

/** Total box width including borders, so boxes share a rhythm down the timeline. */
const BOX_WIDTH = 64

/** The timeline's opening and closing caps. */
const TOP_CAP = '\u256d'
const BOTTOM_CAP = '\u2570'

/** The rail and its two spaces, which a box sits to the right of. */
const GUTTER_WIDTH = 3

let wroteFirstBlock = false
let closeScheduled = false

/**
 * Closes the timeline once, when the process ends.
 *
 * A command that runs another command — picking a row in `application:list` and opening it with
 * `application:get` — would otherwise stamp a `╰` in the middle of the run and start a second
 * timeline. Deferring the cap to exit keeps the whole session reading as one continuous piece of
 * work, whatever nesting happened inside it.
 */
function scheduleClose(): void {
  if (closeScheduled) {
    return
  }

  closeScheduled = true

  process.once('exit', () => {
    process.stdout.write(
      `${toText(glyph.bar)}\n${toText(<Text color={RAIL_COLOR}>{BOTTOM_CAP}</Text>)}\n`,
    )
  })
}

/**
 * `||` rather than `??`: a pty can report 0 columns, and a zero width collapses every box.
 * Treat anything falsy as unknown.
 */
export function columns(): number {
  return process.stdout.columns || 80
}

export function toText(node: ReactNode): string {
  return renderToString(node, { columns: columns() })
}

function writeBlock(node: ReactNode): void {
  const opener = wroteFirstBlock ? glyph.bar : <Text color={RAIL_COLOR}>{TOP_CAP}</Text>

  scheduleClose()
  wroteFirstBlock = true

  process.stdout.write(`${toText(opener)}\n${toText(node)}\n`)
}

export function note(message: string, type: NoteType): void {
  writeBlock(<Note message={message} type={type} />)
}

export const intro = (message: string): void => note(message, 'intro')
export const success = (message: string): void => note(message, 'success')
export const info = (message: string): void => note(message, 'info')
export const warning = (message: string): void => note(message, 'warning')
export const error = (message: string): void => note(message, 'error')

/** Closes the timeline. Every command ends with one. */
/**
 * Ends a command's own output. The timeline's closing cap is not written here — it is deferred to
 * process exit so nested commands read as one continuous run.
 */
export function outro(message = ''): void {
  if (message !== '') {
    note(message, 'intro')
  }
}

/** A resolved value: the label sits in the box's top border, the id in its bottom border. */
export function answered(label: string, value: string, info?: string): void {
  writeBlock(
    <Gutter symbol={glyph.success} isBox={true}>
      <TitledBox
        title={label}
        footer={info}
        width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH - 1)}
      >
        <Text>{value}</Text>
      </TitledBox>
    </Gutter>,
  )
}

export function dataList(entries: readonly DataListEntry[]): void {
  writeBlock(<DataList entries={entries} />)
}

/**
 * Mounts the interactive table and resolves with the chosen row's index, or null if the viewer
 * quit. The instance is cleared before resolving so the next block writes over it.
 */
export type DataTableOptions = {
  title?: string | undefined
  headers: readonly string[]
  rows: readonly DataTableRow[]
  scroll?: number
  /**
   * How the chosen row reads once the table collapses. Defaults to joining the cells, matching
   * Laravel Prompts' submit state; commands usually want a name with its id trailing instead.
   */
  describe?:
    | ((row: DataTableRow) => {
        value: string
        info?: string | undefined
        title?: string | undefined
      })
    | undefined
}

/**
 * Mounts the interactive table and resolves with the chosen row's index, or null if the viewer
 * quit.
 *
 * On selection the table is replaced in place by the same box `answered()` draws, so a resolved
 * value reads identically however it was chosen — picked from a list here, passed as an argument,
 * or resolved from local config.
 */
export async function runDataTable(options: DataTableOptions): Promise<number | null> {
  if (!process.stdout.isTTY) {
    return null
  }

  const chosen = await new Promise<number | null>((resolve) => {
    const instance = render(
      <DataTable
        title={options.title}
        headers={options.headers}
        rows={options.rows}
        scroll={options.scroll ?? 10}
        columns={columns()}
        onSubmit={(index) => {
          instance.clear()
          instance.cleanup()
          resolve(index)
        }}
      />,
      { exitOnCtrlC: false },
    )
  })

  if (chosen === null) {
    return null
  }

  const row = options.rows[chosen]

  if (row !== undefined) {
    const { value, info } = options.describe?.(row) ?? { value: row.join(', ') }

    answered(options.describe?.(row)?.title ?? options.title ?? '', value, info)
  }

  return chosen
}

/** Mounts a live spinner for the duration of the work, then clears it. */
export async function withSpinner<T>(label: string, work: () => Promise<T>): Promise<T> {
  if (!process.stdout.isTTY) {
    return work()
  }

  const instance = render(<Spinner label={label} />, { exitOnCtrlC: false })

  try {
    return await work()
  } finally {
    instance.clear()
    // `cleanup()` rather than `unmount()`: Ink keeps one instance per stdout, and unmount leaves
    // it registered, so the next `render()` reuses a torn-down instance. It still draws, but its
    // stdin listeners are gone — which silently breaks every key in the next interactive view.
    instance.cleanup()
  }
}

export type { DataListEntry, DataTableRow }
