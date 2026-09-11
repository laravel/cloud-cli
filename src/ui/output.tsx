import type { Instance } from 'ink'
import { render, renderToString, Text } from 'ink'
import type { ReactNode } from 'react'
import { EXIT_CODES } from '../core/exit-codes.js'
import { AutoComplete } from './components/AutoComplete.js'
import { CodeBlock } from './components/CodeBlock.js'
import { Confirm } from './components/Confirm.js'
import type { DataListEntry } from './components/DataList.js'
import { DataList } from './components/DataList.js'
import type { DataTableRow } from './components/DataTable.js'
import { DataTable } from './components/DataTable.js'
import { Gutter } from './components/Gutter.js'
import type { MultiSelectOption } from './components/MultiSelect.js'
import { MultiSelect } from './components/MultiSelect.js'
import { NumberInput } from './components/NumberInput.js'
import type { NoteType } from './components/Note.js'
import { PASSWORD_MASK, Password } from './components/Password.js'
import { Note } from './components/Note.js'
import type { TableRow } from './components/Table.js'
import { Table } from './components/Table.js'
import type { SelectOption } from './components/Select.js'
import { Select } from './components/Select.js'
import { SlideIn, SlideInFrame } from './components/SlideIn.js'
import { Spinner } from './components/Spinner.js'
import { Task, TaskMessages } from './components/Task.js'
import { Textarea } from './components/Textarea.js'
import { TextInput } from './components/TextInput.js'
import { TitledBox } from './components/TitledBox.js'
import { glyph, RAIL_COLOR } from './glyphs.js'
import { graphemes } from './keys.js'
import { type Info, infoText } from './options.js'
import type { RequiredOption } from './validate.js'
import type { TaskLogger, TaskMessage } from './task-log.js'
import { createTaskStore, headlessLogger } from './task-log.js'

/**
 * The only place human output reaches the terminal — one door is what lets a mounted Ink view
 * take over safely. JSON runs never reach here; `CloudCommand.ui()` hands back the no-op surface.
 *
 * One-shot blocks go through `renderToString`, so a static command never mounts a reconciler.
 */

const BOX_WIDTH = 64

const TOP_CAP = '\u256d'
const BOTTOM_CAP = '\u2570'

const GUTTER_WIDTH = 3

let wroteFirstBlock = false
let closeScheduled = false

/**
 * Closed once, at process exit. A command that runs another would otherwise stamp a `╰` mid-run
 * and start a second timeline.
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
 * Takes a live view off the screen.
 *
 * Ink throttles renders, so a state change from the last moment of a view's life can still be
 * pending — clearing before it flushes leaves the frame repainted underneath. `cleanup()` rather
 * than `unmount()`: unmount leaves the instance registered, so the next `render()` reuses a torn
 * down one — it draws, but its stdin listeners are gone.
 */
async function close(instance: Instance): Promise<void> {
  await instance.waitUntilRenderFlush()
  instance.clear()
  instance.cleanup()
}

/** `||` not `??`: a pty can report 0 columns, and a zero width collapses every box. */
export function columns(): number {
  return process.stdout.columns || 80
}

export function toText(node: ReactNode): string {
  return renderToString(node, { columns: columns() })
}

/** The rail line above a block — or the cap, when it is the first thing on the timeline. */
function writeOpener(): void {
  const opener = wroteFirstBlock ? glyph.bar : <Text color={RAIL_COLOR}>{TOP_CAP}</Text>

  scheduleClose()
  wroteFirstBlock = true

  process.stdout.write(`${toText(opener)}\n`)
}

function writeBlock(node: ReactNode): void {
  writeOpener()

  process.stdout.write(`${toText(node)}\n`)
}

export function note(message: string, type: NoteType): void {
  writeBlock(<Note message={message} type={type} />)
}

export const intro = (message: string): void => note(message, 'intro')
export const success = (message: string): void => note(message, 'success')
export const info = (message: string): void => note(message, 'info')
export const warning = (message: string): void => note(message, 'warning')
export const error = (message: string): void => note(message, 'error')

/** Ends a command's output. The closing cap is deferred to exit; see `scheduleClose`. */
export function outro(message = ''): void {
  if (message !== '') {
    note(message, 'intro')
  }
}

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

/** A cell may hold several lines; everything after the first renders dim. */
export function table(options: { headers?: readonly string[]; rows: readonly TableRow[] }): void {
  writeBlock(<Table headers={options.headers} rows={options.rows} columns={columns()} />)
}

/** `php` is highlighted and titled Code; anything else is output, shown as it came. */
export function codeBlock(code: string, language = 'php'): void {
  writeBlock(
    <CodeBlock
      code={code}
      language={language}
      width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
    />,
  )
}

export function dataList(entries: readonly DataListEntry[]): void {
  writeBlock(<DataList entries={entries} />)
}

export type DataTableOptions = {
  title?: string | undefined
  headers: readonly string[]
  rows: readonly DataTableRow[]
  scroll?: number
  /** How the chosen row reads once the table collapses. Defaults to joining the cells. */
  describe?:
    | ((row: DataTableRow) => {
        value: string
        info?: string | undefined
        title?: string | undefined
      })
    | undefined
}

/**
 * The interactive table, the way `dataList` is the static list. On selection it collapses into
 * the box `answered()` draws, so a resolved value reads the same however it was chosen.
 */
export async function dataTable(options: DataTableOptions): Promise<number | null> {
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
          void close(instance).then(() => resolve(index))
        }}
        onCancel={() => {
          void close(instance).then(() => cancel(options.title ?? '', ''))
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

/**
 * Renders the cancelled block and stops the program.
 *
 * Prompts does the same: Ctrl-C is not a value a command has to handle, it ends the run. The
 * frame stays gray — the glyph, title and message carry the state, as everywhere else.
 */
export function cancel(label: string, value: string): never {
  writeBlock(
    <>
      <Gutter isBox={true} symbol={glyph.failure}>
        <TitledBox
          title={label}
          titleColor="red"
          width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
        >
          <Text dimColor strikethrough>
            {value === '' ? ' ' : value}
          </Text>
        </TitledBox>
      </Gutter>
      <Gutter>
        <Text color="red">Cancelled.</Text>
      </Gutter>
    </>,
  )

  process.exit(EXIT_CODES.interrupted)
}

/** A password prompt takes no default: a pre-filled secret nobody can read is a trap. */
export type PasswordOptions = Omit<TextOptions, 'defaultValue'>

export type TextOptions = {
  label: string
  placeholder?: string
  defaultValue?: string
  hint?: string
  required?: RequiredOption
  validate?: ((value: string) => string | undefined) | undefined
  transform?: ((value: string) => string) | undefined
}

/**
 * Both text prompts, since they differ only in whether the value is shown. The masked value is
 * what reaches `answered()` and the cancelled block — the real one is only ever returned.
 */
async function runTextInput(options: TextOptions, masked: boolean): Promise<string> {
  const display = (value: string): string =>
    masked ? PASSWORD_MASK.repeat(graphemes(value).length) : value

  const value = await new Promise<string>((resolve) => {
    const shared = {
      label: options.label,
      placeholder: options.placeholder ?? '',
      hint: options.hint ?? '',
      required: options.required ?? false,
      validate: options.validate,
      transform: options.transform,
      width: Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH),
      onSubmit: (entered: string) => {
        void close(instance).then(() => resolve(entered))
      },
      onCancel: (entered: string) => {
        void close(instance).then(() => cancel(options.label, display(entered)))
      },
    }

    const instance = render(
      masked ? (
        <Password {...shared} />
      ) : (
        <TextInput {...shared} defaultValue={options.defaultValue ?? ''} />
      ),
      { exitOnCtrlC: false },
    )
  })

  answered(options.label, display(value))

  return value
}

/** Resolves with the entered value. Collapses into `answered()` on submit. */
export const text = (options: TextOptions): Promise<string> => runTextInput(options, false)

/** As `text`, but the value renders as bullets throughout. */
export const password = (options: PasswordOptions): Promise<string> => runTextInput(options, true)

export type NumberOptions = {
  label: string
  placeholder?: string
  defaultValue?: number
  hint?: string
  min?: number
  max?: number
  step?: number
  required?: RequiredOption
  validate?: ((value: number) => string | undefined) | undefined
}

/** Resolves with the number, or null when left blank and not required. */
export async function number(options: NumberOptions): Promise<number | null> {
  const entered = await new Promise<string>((resolve) => {
    const instance = render(
      <NumberInput
        label={options.label}
        placeholder={options.placeholder ?? ''}
        defaultValue={options.defaultValue === undefined ? '' : String(options.defaultValue)}
        hint={options.hint ?? ''}
        min={options.min}
        max={options.max}
        step={options.step ?? 1}
        required={options.required ?? false}
        validate={options.validate}
        width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
        onSubmit={(value) => {
          void close(instance).then(() => resolve(value))
        }}
        onCancel={(value) => {
          void close(instance).then(() => cancel(options.label, value))
        }}
      />,
      { exitOnCtrlC: false },
    )
  })

  answered(options.label, entered)

  return entered.trim() === '' ? null : Number(entered)
}

export type SelectOptions = {
  label: string
  options: readonly SelectOption[]
  defaultValue?: string
  hint?: string
  info?: Info<SelectOption | undefined>
  scroll?: number
  searchable?: boolean
  validate?: ((value: string) => string | undefined) | undefined
}

/** Resolves with the chosen option's value. Collapses into `answered()` on submit. */
export async function select(options: SelectOptions): Promise<string> {
  const chosen = await new Promise<SelectOption>((resolve) => {
    const instance = render(
      <Select
        label={options.label}
        options={options.options}
        defaultValue={options.defaultValue ?? ''}
        hint={options.hint ?? ''}
        info={options.info}
        scroll={options.scroll ?? 5}
        searchable={options.searchable ?? false}
        validate={options.validate}
        width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
        onSubmit={(value) => {
          void close(instance).then(() =>
            resolve(options.options.find((option) => option.value === value) as SelectOption),
          )
        }}
        onCancel={(label) => {
          void close(instance).then(() => cancel(options.label, label))
        }}
      />,
      { exitOnCtrlC: false },
    )
  })

  answered(options.label, chosen.label, infoText(options.info, chosen))

  return chosen.value
}

export type ConfirmOptions = {
  label: string
  defaultValue?: boolean
  yes?: string
  no?: string
  hint?: string
  info?: Info<boolean>
  required?: RequiredOption
  validate?: ((value: boolean) => string | undefined) | undefined
}

/** Resolves with the answer. Collapses into `answered()` with the yes/no label. */
export async function confirm(options: ConfirmOptions): Promise<boolean> {
  const yes = options.yes ?? 'Yes'
  const no = options.no ?? 'No'

  const value = await new Promise<boolean>((resolve) => {
    const instance = render(
      <Confirm
        label={options.label}
        defaultValue={options.defaultValue ?? true}
        yes={yes}
        no={no}
        hint={options.hint ?? ''}
        info={options.info}
        required={options.required ?? false}
        validate={options.validate}
        width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
        onSubmit={(answer) => {
          void close(instance).then(() => resolve(answer))
        }}
        onCancel={(chosen) => {
          void close(instance).then(() => cancel(options.label, chosen))
        }}
      />,
      { exitOnCtrlC: false },
    )
  })

  answered(options.label, value ? yes : no, infoText(options.info, value))

  return value
}

export type MultiSelectOptions = {
  label: string
  options: readonly MultiSelectOption[]
  defaultValues?: readonly string[]
  hint?: string
  info?: Info<readonly MultiSelectOption[]>
  scroll?: number
  searchable?: boolean
  required?: RequiredOption
  validate?: ((values: readonly string[]) => string | undefined) | undefined
}

/** Resolves with the chosen values, in the order the options were offered. */
export async function multiselect(options: MultiSelectOptions): Promise<readonly string[]> {
  const values = await new Promise<readonly string[]>((resolve) => {
    const instance = render(
      <MultiSelect
        label={options.label}
        options={options.options}
        defaultValues={options.defaultValues ?? []}
        hint={options.hint ?? ''}
        info={options.info}
        scroll={options.scroll ?? 5}
        searchable={options.searchable ?? false}
        required={options.required ?? false}
        validate={options.validate}
        width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
        onSubmit={(chosen) => {
          void close(instance).then(() => resolve(chosen))
        }}
        onCancel={(labels) => {
          void close(instance).then(() => cancel(options.label, labels.join(', ')))
        }}
      />,
      { exitOnCtrlC: false },
    )
  })

  const picked = options.options.filter((option) => values.includes(option.value))

  answered(
    options.label,
    values.length === 0 ? 'None' : picked.map((option) => option.label).join('\n'),
    infoText(options.info, picked) ?? `${values.length} selected`,
  )

  return values
}

export type AutoCompleteOptions = {
  label: string
  options: readonly string[] | ((value: string) => readonly string[])
  placeholder?: string
  defaultValue?: string
  hint?: string
  required?: RequiredOption
  validate?: ((value: string) => string | undefined) | undefined
  transform?: ((value: string) => string) | undefined
}

/** A text input that suggests the rest of its best match. The value need not be one of them. */
export async function autocomplete(options: AutoCompleteOptions): Promise<string> {
  const value = await new Promise<string>((resolve) => {
    const instance = render(
      <AutoComplete
        label={options.label}
        options={options.options}
        placeholder={options.placeholder ?? ''}
        defaultValue={options.defaultValue ?? ''}
        hint={options.hint ?? ''}
        required={options.required ?? false}
        validate={options.validate}
        transform={options.transform}
        width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
        onSubmit={(entered) => {
          void close(instance).then(() => resolve(entered))
        }}
        onCancel={(entered) => {
          void close(instance).then(() => cancel(options.label, entered))
        }}
      />,
      { exitOnCtrlC: false },
    )
  })

  answered(options.label, value)

  return value
}

export type TextareaOptions = {
  label: string
  placeholder?: string
  defaultValue?: string
  hint?: string
  required?: RequiredOption
  rows?: number
  validate?: ((value: string) => string | undefined) | undefined
  transform?: ((value: string) => string) | undefined
}

/** Enter starts a new line, so Ctrl-D is what submits. */
export async function textarea(options: TextareaOptions): Promise<string> {
  const value = await new Promise<string>((resolve) => {
    const instance = render(
      <Textarea
        label={options.label}
        placeholder={options.placeholder ?? ''}
        defaultValue={options.defaultValue ?? ''}
        hint={options.hint ?? ''}
        required={options.required ?? false}
        rows={options.rows ?? 5}
        validate={options.validate}
        transform={options.transform}
        width={Math.min(BOX_WIDTH, columns() - GUTTER_WIDTH)}
        onSubmit={(entered) => {
          void close(instance).then(() => resolve(entered))
        }}
        onCancel={(entered) => {
          void close(instance).then(() => cancel(options.label, entered))
        }}
      />,
      { exitOnCtrlC: false },
    )
  })

  answered(options.label, value)

  return value
}

export type TaskOptions = {
  label: string
  /** The dim line under the label, for what is happening right now. */
  status?: string
  /** How many log lines stay on screen. */
  limit?: number
  /** Leave the messages on the timeline once it finishes. */
  keepSummary?: boolean
}

/** What a finished task leaves behind: the label and everything it asked to be remembered. */
function TaskSummary({ label, messages }: { label: string; messages: readonly TaskMessage[] }) {
  return (
    <Gutter symbol={glyph.dot}>
      <Text>{label}</Text>
      <TaskMessages messages={messages} width={columns() - GUTTER_WIDTH} />
    </Gutter>
  )
}

/**
 * Runs `work` while showing what it reports. The logger is always safe to call — headless runs
 * get a no-op one — so a task never has to ask whether anyone is watching.
 */
export async function task<T>(
  options: TaskOptions,
  work: (log: TaskLogger) => Promise<T>,
): Promise<T> {
  if (!process.stdout.isTTY) {
    return work(headlessLogger)
  }

  const limit = options.limit ?? 10
  const store = createTaskStore(limit, options.status ?? '')

  const instance = render(
    <Task label={options.label} store={store} limit={limit} width={columns() - GUTTER_WIDTH} />,
    { exitOnCtrlC: false },
  )

  try {
    return await work(store.logger)
  } finally {
    await close(instance)

    const { messages } = store.snapshot()

    if (options.keepSummary === true && messages.length > 0) {
      writeBlock(<TaskSummary label={options.label} messages={messages} />)
    }
  }
}

/**
 * Announces a command in ASCII. `*` marks the loud part of the message.
 *
 * The cap is written before the animation rather than after, so the art hangs off the rail as it
 * arrives instead of shifting down a line once it settles.
 */
export async function slideIn(message: string): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  let signal = (): void => {}

  const finished = new Promise<void>((resolve) => {
    signal = resolve
  })

  writeOpener()

  const instance = render(<SlideIn message={message} onDone={signal} />, { exitOnCtrlC: false })

  await finished
  await close(instance)

  process.stdout.write(`${toText(<SlideInFrame message={message} />)}\n`)
}

/** A label and the work it stands for. `task` is the same idea when the work has more to say. */
export async function spin<T>(label: string, work: () => Promise<T>): Promise<T> {
  if (!process.stdout.isTTY) {
    return work()
  }

  const instance = render(<Spinner label={label} />, { exitOnCtrlC: false })

  try {
    return await work()
  } finally {
    await close(instance)
  }
}

export type { DataListEntry, DataTableRow, Info, MultiSelectOption, SelectOption, TableRow }
