import type { Instance } from 'ink'
import type { ReactElement } from 'react'
import { render, renderToString } from 'ink'
import { Text } from './components/Text.js'
import type { ReactNode } from 'react'
import { EXIT_CODES } from '../core/exit-codes.js'
import { AutoComplete } from './components/AutoComplete.js'
import type { CalloutType } from './components/Callout.js'
import { Callout, calloutMeasure } from './components/Callout.js'
import { expandTabs, longestToken } from './wrap.js'
import { CHROME, CodeBlock, type CodeBlockState } from './components/CodeBlock.js'
import { MetricChart } from './components/MetricChart.js'
import { layoutWidth, metricLayout, type MetricLayout, type MetricRow } from './sparkline.js'
import stringWidth from 'string-width'
import { Confirm } from './components/Confirm.js'
import type { EnvironmentLog } from '../models/types.js'
import type { DataListEntry } from './components/DataList.js'
import { DataList } from './components/DataList.js'
import { DateTime } from './components/DateTime.js'
import type {
  DataTableAction,
  DataTableChoice,
  DataTableFeed,
  DataTableRow,
} from './components/DataTable.js'
import { DataTable } from './components/DataTable.js'
import type { FinishedDeployment, Poll, RunningDeployment } from './components/DeployMonitor.js'
import { DeployMonitor } from './components/DeployMonitor.js'
import { WatchtowerView, type WatchtowerProps } from './components/Watchtower.js'
import { Gutter } from './components/Gutter.js'
import { Intro } from './components/Intro.js'
import { LogLines, LogTail } from './components/LogView.js'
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
import type { CalloutContent } from './elements.js'
import { glyph, RAIL_COLOR } from './glyphs.js'
import { pieces, relative, toMoment } from './moment.js'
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

let openedTimeline = false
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
    // The cap hangs straight off the last block, the way `╭` sits straight on the first. A rail
    // line in between is the spacing *between blocks*, and a cap is not one — it read as the
    // timeline having one more thing to say.
    //
    // A blank line after, so the shell prompt does not land against the cap.
    process.stdout.write(
      `${toText(<Text color={RAIL_COLOR}>{BOTTOM_CAP}</Text>)}\n\n${
        process.stdout.isTTY ? SHOW_CURSOR : ''
      }`,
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
  hideCursor()
}

const SHOW_CURSOR = '\u001B[?25h'
const HIDE_CURSOR = '\u001B[?25l'

/**
 * Ink shows the cursor when a view is unmounted and hides it again on the next mount, so a command
 * that closes a spinner and opens a prompt blinks one at you in between. Nothing here ever wants
 * the terminal's own cursor — a text prompt draws its own as an inverse block — so it stays hidden
 * from the first mount until the process ends.
 */
function hideCursor(): void {
  if (!process.stdout.isTTY) {
    return
  }

  scheduleClose()
  process.stdout.write(HIDE_CURSOR)
}

/**
 * How many live views are mounted. Never more than one: two Ink instances write to the same lines
 * and neither knows about the other's, so the frame tears and the erase count is wrong — a line
 * jumps mid-spinner and the view does not fully clear.
 *
 * It happens by accident rather than by intent: a spinner wraps a write, the write re-fetches
 * through a resolver, and the resolver opens a spinner of its own. Four update commands did this.
 * A nested `spin` or `task` therefore runs its work without drawing — the outer view is already
 * saying something, and the inner one has nothing to add.
 */
let live = 0

/** True when this call owns the screen; false when something above it already does. */
function claim(): boolean {
  live += 1

  return live === 1
}

const release = (): void => {
  live -= 1
}

/**
 * Everything that has to happen around a mounted view, in one place.
 *
 * `spin` and `task` each had their own copy of this and `task`'s forgot to `release()` — so the
 * first task in a run left the screen claimed for ever and every prompt after it was refused with
 * "another view is on screen". `ship` found it: it creates the application under a `task` and then
 * asks what to enable. `deploy`'s failure path had it too, between `updateCommands` and "Re-deploy?".
 *
 * The counter is bookkeeping, and bookkeeping belongs in one function where it cannot be half
 * written. A caller that does not own the screen still runs its work, it just does not draw.
 *
 * **Nothing in `test/` can reach any of this**: `spin` and `task` return early when stdout is not
 * a TTY, so the claim is never taken. `playground:task` ends on a confirm for exactly that reason
 * — the sequence that broke is the one it draws.
 */
async function withScreen<T>(
  mount: () => Instance,
  work: () => Promise<T>,
  finish: () => void = () => {},
): Promise<T> {
  const owns = claim()

  try {
    if (!owns) {
      return await work()
    }

    openTimeline()

    const instance = mount()

    try {
      return await work()
    } finally {
      await close(instance)
      finish()
    }
  } finally {
    release()
  }
}

/** `||` not `??`: a pty can report 0 columns, and a zero width collapses every box. */
export function columns(): number {
  return process.stdout.columns || 80
}

export function toText(node: ReactNode): string {
  return renderToString(node, { columns: columns() })
}

/**
 * The cap, written once by whatever draws first.
 *
 * A live view has to open the timeline too, not just a static block. Resolving the API token is
 * a spinner and then a picker, and it runs *before* the intro in every command — so leaving this
 * to the first `writeBlock` meant the token prompt hung in space with no rail above it, and the
 * cap only appeared once the picker cleared. The settled output is the same either way; what
 * differs is everything you watch on the way there.
 */
function openTimeline(): void {
  if (openedTimeline) {
    return
  }

  openedTimeline = true

  scheduleClose()

  // A blank line first: the cap would otherwise sit directly under the command someone typed, and
  // nothing else separates what they asked for from what happened.
  process.stdout.write(`\n${toText(<Text color={RAIL_COLOR}>{TOP_CAP}</Text>)}\n`)
}

/** The blank rail line between blocks. The first block needs none: the cap is already above it. */
function writeOpener(): void {
  openTimeline()

  if (wroteFirstBlock) {
    process.stdout.write(`${toText(glyph.bar)}\n`)
  }

  wroteFirstBlock = true
}

function writeBlock(node: ReactNode): void {
  writeOpener()

  process.stdout.write(`${toText(node)}\n`)
}

/**
 * A column of air at the right edge that nothing may write into.
 *
 * A block sized to exactly the terminal puts its last character in the terminal's last cell, and
 * the wrap then arrives a character earlier than the layout expected — the remainder lands on the
 * line below, indented back under the rail, where it reads as a new value rather than the rest of
 * the one above. `command:get`'s output column is where that looks worst, since machine output is
 * full of lines within a character or two of the width.
 *
 * Keeping a column back costs one character and makes the right edge the same everywhere.
 */
const MARGIN = 1

/** The columns a block may draw into, rail included. */
const usable = (): number => Math.max(GUTTER_WIDTH + 1, columns() - MARGIN)

/** The columns a block has for its own content, once the rail has taken what it needs. */
const contentColumns = (): number => usable() - GUTTER_WIDTH

/** Boxes share a width so they keep a rhythm down the timeline; content wraps rather than grows. */
const boxWidth = (): number => Math.min(BOX_WIDTH, contentColumns())

/**
 * The shared measure, widened for something that cannot be broken — and never past the terminal.
 *
 * The rhythm is worth keeping and a block sized to its content is not, which is why `boxWidth` is
 * a constant. But a URL longer than the measure has to be cut to fit, and half a URL cannot be
 * copied out of a terminal. So the one thing that widens a block is a token that would otherwise
 * be broken, and only as far as the terminal allows: below that width it is cut either way, and
 * cutting it inside a box at least keeps the frame straight.
 */
const measureFor = (needed: number): number =>
  Math.min(contentColumns(), Math.max(BOX_WIDTH, needed))

export function note(message: string, type: NoteType): void {
  writeBlock(<Note message={message} type={type} width={measureFor(longestToken(message))} />)
}

/** Opens a command. Its own component, not a `note` — see `Intro`. */
export function intro(message: string): void {
  writeBlock(<Intro message={message} />)
}
export const success = (message: string): void => note(message, 'success')
export const info = (message: string): void => note(message, 'info')
export const warning = (message: string): void => note(message, 'warning')
export const error = (message: string): void => note(message, 'error')

/**
 * A titled block for something that needs more than a line: prose, a list, a link. `note` is the
 * one-liner; this is what to reach for when the message has steps in it.
 *
 * Content is a string or a list of parts built with the factories in `ui/elements.ts`, which hold
 * no Ink and so cost a JSON run nothing to import.
 */
export function callout(
  label: string,
  content: string | readonly CalloutContent[],
  options: { type?: CalloutType; info?: string } = {},
): void {
  const parts = typeof content === 'string' ? [content] : content

  writeBlock(
    <Callout
      label={label}
      content={parts}
      type={options.type}
      info={options.info}
      // The right border, and a column of air before it: a line that runs flush into the frame
      // reads as overflowing it, which is the opposite of what growing the box is for.
      width={measureFor(calloutMeasure(parts) + 2)}
    />,
  )
}

export function answered(label: string, value: string, info?: string): void {
  writeBlock(
    <Gutter symbol={glyph.success} isBox={true}>
      <TitledBox title={label} footer={info} width={boxWidth()}>
        <Text>{value}</Text>
      </TitledBox>
    </Gutter>,
  )
}

/** A cell may hold several lines; everything after the first renders dim. */
export function table(options: {
  headers?: readonly string[]
  rows: readonly TableRow[]
  /** Dim every line of a cell after the first, for a value with a description under it. */
  subtext?: boolean
}): void {
  writeBlock(
    <Table
      headers={options.headers}
      rows={options.rows}
      columns={usable()}
      subtext={options.subtext}
    />,
  )
}

/** A language `highlight.ts` registers is highlighted and titled Code; anything else is output, shown as it came. */
export function codeBlock(
  code: string,
  language = 'php',
  options: {
    title?: string
    footer?: string
    state?: CodeBlockState
    /** Grow to fit the longest line, as far as the terminal allows, rather than wrap it. */
    fit?: boolean
  } = {},
): void {
  const { fit = false, ...rest } = options
  const shown = expandTabs(code)
  const width = fit ? measureFor(outputMeasure(shown, rest.title)) : boxWidth()

  writeBlock(<CodeBlock code={shown} language={language} {...rest} width={width} />)
}

export type OutputStep = {
  title: string
  output: string
  footer?: string
  state: CodeBlockState
}

/**
 * A metric as sparklines, a row per series.
 *
 * Grown past the shared box width until the line has `SPARK_WIDTH` columns, as far as the
 * terminal allows: a day is seventy-odd points, and in the columns a 64-wide box leaves beside the
 * figures a third of them would be folded away. The width comes from the layout, so every chart in
 * a run grows to the same size.
 */
export function metricChart(
  title: string,
  rows: readonly MetricRow[],
  options: { empty: string; footer?: string; layout?: MetricLayout },
): void {
  const layout = options.layout ?? metricLayout(rows)

  writeBlock(
    <MetricChart
      title={title}
      rows={rows}
      {...options}
      layout={layout}
      width={measureFor(layoutWidth(layout) + SPARK_WIDTH)}
    />,
  )
}

const SPARK_WIDTH = 60

/**
 * A sequence of steps, a box each, all at one width: sized per box they would step in and out
 * down the rail, which reads as structure where there is none.
 */
export function outputSteps(steps: readonly OutputStep[]): void {
  const shown = steps.map((step) => ({ ...step, output: expandTabs(step.output) }))
  const width = measureFor(
    Math.max(0, ...shown.map((step) => outputMeasure(step.output, step.title))),
  )

  for (const { title, output, footer, state } of shown) {
    writeBlock(
      <CodeBlock
        code={output}
        language="output"
        title={title}
        state={state}
        {...(footer === undefined ? {} : { footer })}
        // Only a step that ran can have printed nothing. One that never ran gets the dash an absent
        // value takes everywhere else, so its box is not a title pressed onto a footer.
        empty={state === 'idle' ? '—' : 'No output'}
        width={width}
      />,
    )
  }
}

/**
 * The box width output needs to go unwrapped: its longest line with the padding, the border and a
 * column of air a grown callout also keeps — or its title, with the rule and corner beside it.
 */
const outputMeasure = (output: string, title: string | undefined): number =>
  Math.max(
    stringWidth(title ?? '') + 4,
    ...output
      .trim()
      .split('\n')
      .map((line) => stringWidth(line) + CHROME + 1),
  )

export function dataList(entries: readonly DataListEntry[]): void {
  writeBlock(<DataList entries={entries} width={contentColumns()} />)
}

export type DataTableOptions = {
  title?: string | undefined
  headers: readonly string[]
  rows: readonly DataTableRow[]
  /** For a list the API pages: where the rows after `rows` come from, and how to search it. */
  feed?: DataTableFeed | undefined
  scroll?: number
  /** Extra keys that act on the highlighted row. Enter always selects. */
  actions?: readonly DataTableAction[]
  /** As `select`'s: false leaves nothing behind when the table collapses. */
  announce?: boolean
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
type PromptHandlers<Submitted, Canceled> = {
  width: number
  onSubmit: (value: Submitted) => void
  onCancel: (value: Canceled) => void
}

type PromptSpec<Submitted, Canceled> = {
  /** The title of the box, and of the answered and canceled blocks that replace it. */
  label: string
  element: (handlers: PromptHandlers<Submitted, Canceled>) => ReactElement
  /**
   * How the answer reads once the prompt collapses. `null` leaves no block behind, and `label`
   * overrides the prompt's own — a chosen table row names itself.
   */
  describe: (
    value: Submitted,
  ) => { value: string; info?: string | undefined; label?: string | undefined } | null
  /** How the abandoned answer reads in the canceled block. */
  canceled: (value: Canceled) => string
}

/**
 * Mount a prompt, wait for it, and leave the right block on the timeline.
 *
 * Every prompt does exactly this and used to do it in its own copy, which is how a race in
 * `close()` came to need fixing fourteen times.
 */
async function runPrompt<Submitted, Canceled>(
  spec: PromptSpec<Submitted, Canceled>,
): Promise<Submitted> {
  if (!claim()) {
    release()

    throw new Error(
      `Cannot ask "${spec.label}" while another view is on screen. A prompt inside a \`spin\` or \`task\` cannot be seen or typed into — resolve what you need before the work starts.`,
    )
  }

  try {
    const submitted = await new Promise<Submitted>((resolve) => {
      openTimeline()

      const instance: Instance = render(
        spec.element({
          width: boxWidth(),
          onSubmit: (value) => {
            void close(instance).then(() => resolve(value))
          },
          onCancel: (value) => {
            void close(instance).then(() => cancel(spec.label, spec.canceled(value)))
          },
        }),
        { exitOnCtrlC: false },
      )
    })

    const described = spec.describe(submitted)

    if (described !== null) {
      answered(described.label ?? spec.label, described.value, described.info)
    }

    return submitted
  } finally {
    // In a `finally`, not on submit: a prompt that throws would otherwise leave the count up and
    // every later view would quietly decline to draw.
    release()
  }
}

/**
 * With `actions`, the answer says which key was pressed as well as which row — the caller has to
 * know whether Enter or `r` was hit. Without them there is only ever one answer, so it stays the
 * row index and the twenty-one callers that want nothing else are left alone.
 */
export async function dataTable(
  options: DataTableOptions & { actions: readonly DataTableAction[] },
): Promise<DataTableChoice | null>
export async function dataTable(options: DataTableOptions): Promise<DataTableRow | null>
export async function dataTable(
  options: DataTableOptions,
): Promise<DataTableChoice | DataTableRow | null> {
  if (!process.stdout.isTTY) {
    return null
  }

  const chosen = await runPrompt<DataTableChoice | null, void>({
    label: options.title ?? '',
    // The width it is handed goes unused: a table fills the terminal rather than sharing the
    // fixed box rhythm, which is why it draws its own right edge.
    element: ({ onSubmit, onCancel }) => (
      <DataTable
        title={options.title}
        headers={options.headers}
        rows={options.rows}
        feed={options.feed}
        scroll={options.scroll ?? 10}
        actions={options.actions}
        columns={usable()}
        onSubmit={onSubmit}
        onCancel={() => onCancel()}
      />
    ),
    describe: (choice) => {
      const row = choice?.row

      if (row === undefined || options.announce === false) {
        return null
      }

      const { value, info, title } = options.describe?.(row) ?? { value: row.join(', ') }

      return { value, info, label: title }
    },
    canceled: () => '',
  })

  if (options.actions !== undefined) {
    return chosen
  }

  return chosen === null ? null : chosen.row
}

/**
 * Renders the canceled block and stops the program.
 *
 * Ctrl-C is not a value a command has to handle, it ends the run. The frame stays gray — the
 * glyph, title and message carry the state, as everywhere else.
 */
export function cancel(label: string, value: string): never {
  writeBlock(
    <>
      <Gutter isBox={true} symbol={glyph.failure}>
        <TitledBox title={label} titleColor="red" width={boxWidth()}>
          <Text dimColor strikethrough>
            {value === '' ? ' ' : value}
          </Text>
        </TitledBox>
      </Gutter>
      <Gutter>
        <Text color="red">Canceled.</Text>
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
 * what reaches `answered()` and the canceled block — the real one is only ever returned.
 */
async function runTextInput(options: TextOptions, masked: boolean): Promise<string> {
  const display = (value: string): string =>
    masked ? PASSWORD_MASK.repeat(graphemes(value).length) : value

  return runPrompt<string, string>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => {
      const shared = {
        label: options.label,
        placeholder: options.placeholder ?? '',
        hint: options.hint ?? '',
        required: options.required ?? false,
        validate: options.validate,
        transform: options.transform,
        width,
        onSubmit,
        onCancel,
      }

      return masked ? (
        <Password {...shared} />
      ) : (
        <TextInput {...shared} defaultValue={options.defaultValue ?? ''} />
      )
    },
    describe: (value) => ({ value: display(value) }),
    canceled: display,
  })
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
  const entered = await runPrompt<string, string>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => (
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
        width={width}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    ),
    describe: (value) => ({ value }),
    canceled: (value) => value,
  })

  return entered.trim() === '' ? null : Number(entered)
}

/**
 * Below this, a search box is chrome for nothing: the whole list is already on screen, and the
 * `/ Search` row costs a line and a keybinding to filter four items.
 *
 * Applied here so the threshold is written once rather than at every call site, and so the two
 * prompts agree on it. The component draws what it is told.
 */
const SEARCHABLE_FROM = 10

const searchable = (options: { searchable?: boolean; options: readonly unknown[] }): boolean =>
  options.searchable === true && options.options.length >= SEARCHABLE_FROM

export type SelectOptions = {
  label: string
  options: readonly SelectOption[]
  defaultValue?: string
  hint?: string
  info?: Info<SelectOption | undefined>
  scroll?: number
  searchable?: boolean
  validate?: ((value: string) => string | undefined) | undefined
  /**
   * Whether the answer stays on screen. A picker collapses into `answered()` by default, so a
   * value reads the same however it was arrived at — but a caller that is about to print the
   * same thing in full does not want it said twice.
   */
  announce?: boolean
}

/** Resolves with the chosen option's value. Collapses into `answered()` on submit. */
export async function select(options: SelectOptions): Promise<string> {
  const chosen = (value: string): SelectOption | undefined =>
    options.options.find((option) => option.value === value)

  return runPrompt<string, string>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => (
      <Select
        label={options.label}
        options={options.options}
        defaultValue={options.defaultValue ?? ''}
        hint={options.hint ?? ''}
        info={options.info}
        scroll={options.scroll ?? 5}
        searchable={searchable(options)}
        validate={options.validate}
        width={width}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    ),
    describe: (value) =>
      options.announce === false
        ? null
        : {
            value: chosen(value)?.label ?? value,
            info: infoText(options.info, chosen(value)),
          },
    canceled: (label) => label,
  })
}

export type DateTimeOptions = {
  label: string
  /** Defaults to `latest`. */
  defaultValue?: Date
  /** The window. Nothing outside it can be submitted, so there is nothing to validate. */
  earliest: Date
  latest: Date
  hint?: string
}

/** A moment in time, a field at a time. Resolves with a `Date`; see `DateTime`. */
export async function dateTime(options: DateTimeOptions): Promise<Date> {
  return runPrompt<Date, Date>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => (
      <DateTime
        label={options.label}
        defaultValue={options.defaultValue}
        earliest={options.earliest}
        latest={options.latest}
        {...(options.hint === undefined ? {} : { hint: options.hint })}
        width={width}
        onSubmit={onSubmit}
        onCancel={() => onCancel(options.defaultValue ?? options.latest)}
      />
    ),
    describe: (value) => ({ value: stamp(value), info: relative(toMoment(value), new Date()) }),
    canceled: (value) => stamp(value),
  })
}

/** `2026-09-15 14:30` — what the prompt showed, not the ISO the API is sent. */
const stamp = (value: Date): string =>
  pieces(toMoment(value))
    .map((piece) => piece.text + piece.after)
    .join('')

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

  return runPrompt<boolean, string>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => (
      <Confirm
        label={options.label}
        defaultValue={options.defaultValue ?? true}
        yes={yes}
        no={no}
        hint={options.hint ?? ''}
        info={options.info}
        required={options.required ?? false}
        validate={options.validate}
        width={width}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    ),
    describe: (value) => ({ value: value ? yes : no, info: infoText(options.info, value) }),
    canceled: (chosen) => chosen,
  })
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
  const picked = (values: readonly string[]): readonly MultiSelectOption[] =>
    options.options.filter((option) => values.includes(option.value))

  return runPrompt<readonly string[], readonly string[]>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => (
      <MultiSelect
        label={options.label}
        options={options.options}
        defaultValues={options.defaultValues ?? []}
        hint={options.hint ?? ''}
        info={options.info}
        scroll={options.scroll ?? 5}
        searchable={searchable(options)}
        required={options.required ?? false}
        validate={options.validate}
        width={width}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    ),
    describe: (values) => ({
      value:
        values.length === 0
          ? 'None'
          : picked(values)
              .map((option) => option.label)
              .join('\n'),
      info: infoText(options.info, picked(values)) ?? `${values.length} selected`,
    }),
    canceled: (labels) => labels.join(', '),
  })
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
  return runPrompt<string, string>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => (
      <AutoComplete
        label={options.label}
        options={options.options}
        placeholder={options.placeholder ?? ''}
        defaultValue={options.defaultValue ?? ''}
        hint={options.hint ?? ''}
        required={options.required ?? false}
        validate={options.validate}
        transform={options.transform}
        width={width}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    ),
    describe: (value) => ({ value }),
    canceled: (value) => value,
  })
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
  return runPrompt<string, string>({
    label: options.label,
    element: ({ width, onSubmit, onCancel }) => (
      <Textarea
        label={options.label}
        placeholder={options.placeholder ?? ''}
        defaultValue={options.defaultValue ?? ''}
        hint={options.hint ?? ''}
        required={options.required ?? false}
        rows={options.rows ?? 5}
        validate={options.validate}
        transform={options.transform}
        width={width}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    ),
    describe: (value) => ({ value }),
    canceled: (value) => value,
  })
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
      <TaskMessages messages={messages} width={contentColumns()} />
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

  return withScreen(
    () =>
      render(<Task label={options.label} store={store} limit={limit} width={contentColumns()} />, {
        exitOnCtrlC: false,
      }),
    () => work(store.logger),
    () => {
      const { messages } = store.snapshot()

      if (options.keepSummary === true && messages.length > 0) {
        writeBlock(<TaskSummary label={options.label} messages={messages} />)
      }
    },
  )
}

/**
 * Announces a command in ASCII. `*` marks the loud part of the message.
 *
 * It sits **under** the intro, not above it: the banner is what names the command, and art with no
 * title over it is a riddle. The rail line above it is written before the animation mounts rather
 * than after, so the art arrives in its final place instead of shifting down a line once it
 * settles — which is why this goes through `writeOpener` like every other block.
 */
export async function slideIn(message: string): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  const { fontFor } = await import('./font.js')
  const font = fontFor(message, contentColumns())

  // Too narrow for even the smallest face. See `fontFor`.
  if (font === null) {
    return
  }

  let signal = (): void => {}

  const finished = new Promise<void>((resolve) => {
    signal = resolve
  })

  writeOpener()

  const instance = render(<SlideIn message={message} font={font} onDone={signal} />, {
    exitOnCtrlC: false,
  })

  await finished
  await close(instance)

  process.stdout.write(`${toText(<SlideInFrame message={message} font={font} />)}\n`)
}

/** A label and the work it stands for. `task` is the same idea when the work has more to say. */
export async function spin<T>(label: string, work: () => Promise<T>): Promise<T> {
  if (!process.stdout.isTTY) {
    return work()
  }

  return withScreen(() => render(<Spinner label={label} />, { exitOnCtrlC: false }), work)
}

/** Everything that was already in the window, as one block. */
export function logs(entries: readonly EnvironmentLog[]): void {
  writeBlock(<LogLines entries={entries} width={contentColumns()} />)
}

export type LogTailOptions = {
  /** Everything since the last call. The caller owns the cursor. */
  poll: () => Promise<readonly EnvironmentLog[]>
  everyMs: number
}

/** Tails until `q`, Ctrl-C, or a failed fetch. Cannot nest, for `deployMonitor`'s reason. */
export async function logTail(options: LogTailOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  if (live > 0) {
    throw new Error('Cannot tail logs while another view is on screen.')
  }

  let signal: (error?: unknown) => void = () => {}

  const watched = new Promise<void>((resolve, reject) => {
    signal = (error) => {
      if (error === undefined) {
        resolve()

        return
      }

      reject(error)
    }
  })

  return withScreen(
    () =>
      render(
        <LogTail
          poll={options.poll}
          onDone={signal}
          width={contentColumns()}
          everyMs={options.everyMs}
        />,
        { exitOnCtrlC: false },
      ),
    () => watched,
  )
}

export type DeployMonitorOptions = {
  poll: (watching: string | null) => Promise<Poll>
  /** What `o` does. Omitted when there is nowhere to go. */
  onOpen?: (() => void) | undefined
  idleMs?: number | undefined
  activeMs?: number | undefined
  giveUpMs?: number | undefined
}

/**
 * Watches an environment until there is nothing left to watch, `q` is pressed, or polling fails.
 *
 * Unlike `spin` and `task` this cannot run beneath another view: its promise is resolved by the
 * component, so a call that did not own the screen would draw nothing and wait for ever. It is a
 * command's whole body, never a step inside one, so saying so is cheaper than making it possible.
 */
export async function deployMonitor(options: DeployMonitorOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  if (live > 0) {
    throw new Error('Cannot watch deployments while another view is on screen.')
  }

  let signal: (error?: unknown) => void = () => {}

  const watched = new Promise<void>((resolve, reject) => {
    signal = (error) => {
      if (error === undefined) {
        resolve()

        return
      }

      reject(error)
    }
  })

  return withScreen(
    () =>
      render(
        <DeployMonitor
          poll={options.poll}
          onOpen={options.onOpen ?? null}
          onDone={signal}
          width={contentColumns()}
          boxWidth={boxWidth()}
          idleMs={options.idleMs}
          activeMs={options.activeMs}
          giveUpMs={options.giveUpMs}
        />,
        { exitOnCtrlC: false },
      ),
    () => watched,
  )
}

export type WatchtowerOptions = Omit<WatchtowerProps, 'onDone'>

const ALTERNATE_SCREEN = '\u001B[?1049h'
const MAIN_SCREEN = '\u001B[?1049l'

/**
 * An environment on the whole screen until `q`.
 *
 * The one view drawn off the timeline: it takes the terminal's alternate screen, so what was on
 * screen before comes back untouched when it closes and the timeline carries on under the intro.
 * Cannot nest, for `deployMonitor`'s reason.
 */
export async function watchtower(options: WatchtowerOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  if (live > 0) {
    throw new Error('Cannot open the watchtower while another view is on screen.')
  }

  let signal: () => void = () => {}

  const watched = new Promise<void>((resolve) => {
    signal = resolve
  })

  // Ahead of the exit handler that draws the closing cap, so a run that dies mid-watch still
  // hands the terminal back and the cap lands on the main screen rather than in the one leaving.
  const leave = (): void => {
    process.stdout.write(MAIN_SCREEN)
  }

  return withScreen(
    () => {
      process.prependListener('exit', leave)
      process.stdout.write(ALTERNATE_SCREEN)

      return render(<WatchtowerView {...options} onDone={signal} />, { exitOnCtrlC: false })
    },
    () => watched,
    () => {
      process.off('exit', leave)
      leave()
    },
  )
}

export type {
  DataListEntry,
  DataTableRow,
  FinishedDeployment,
  Info,
  MultiSelectOption,
  Poll,
  RunningDeployment,
  SelectOption,
  TableRow,
}
