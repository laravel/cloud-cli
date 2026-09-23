import { headlessLogger } from './task-log.js'

/**
 * The human-output surface, taken straight from the module that implements it rather than
 * restated here — restating it meant every new prompt had to be declared twice, and they drifted.
 *
 * `typeof import` is erased, so naming the module costs nothing at runtime and JSON runs still
 * never load Ink. `Omit` rather than a list of names on purpose: a new export belongs to the
 * surface by default, and this file stops compiling until it has a no-op.
 *
 * The three left out are plumbing, not output: `columns` and `toText` measure and render for the
 * module itself, and `cancel` returns `never` because it ends the process — there is no no-op
 * version of that.
 */
export type Ui = Omit<typeof import('./output.js'), 'cancel' | 'columns' | 'toText'>

/** Handed back on JSON runs, so human chrome can never leak into machine output. */
export const headlessUi: Ui = {
  note: () => {},
  callout: () => {},
  intro: () => {},
  success: () => {},
  info: () => {},
  warning: () => {},
  error: () => {},
  answered: () => {},
  table: () => {},
  codeBlock: () => {},
  outputSteps: () => {},
  metricChart: () => {},
  dataList: () => {},
  slideIn: () => Promise.resolve(),

  // A headless run answers nothing, so every prompt reports the absence of an answer rather than
  // a value someone might act on. `confirm` says no: it guards the destructive commands.
  text: () => Promise.resolve(''),
  password: () => Promise.resolve(''),
  textarea: () => Promise.resolve(''),
  autocomplete: () => Promise.resolve(''),
  select: () => Promise.resolve(''),
  multiselect: () => Promise.resolve([]),
  number: () => Promise.resolve(null),
  confirm: () => Promise.resolve(false),
  dataTable: () => Promise.resolve(null),
  // The window's end, which is the default the prompt would have opened on.
  dateTime: (options) => Promise.resolve(options.latest),

  // A headless run has the loop in the command instead: it emits a line per status change,
  // which is the same events without a thousand identical ones in a CI log.
  deployMonitor: () => Promise.resolve(),
  logs: () => {},
  logTail: () => Promise.resolve(),
  // A headless run takes one look and emits it instead; see `watchtower`.
  watchtower: () => Promise.resolve(),

  task: (_options, work) => work(headlessLogger),
  spin: (_label, work) => work(),
}
