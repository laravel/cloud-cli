import { headlessUi as nibHeadless } from '@laravel/nib/headless'

/**
 * The human-output surface, taken straight from the module that implements it rather than
 * restated here — restating it meant every new prompt had to be declared twice, and they drifted.
 *
 * `typeof import` is erased, so naming the module costs nothing at runtime and JSON runs still
 * never load Ink. `Omit` rather than a list of names on purpose: a new export belongs to the
 * surface by default, and this file stops compiling until it has a no-op.
 *
 * `cancel` is left out because it returns `never`: it ends the process, and there is no no-op
 * version of that.
 */
export type Ui = Omit<typeof import('./output.js'), 'cancel'>

/** Handed back on JSON runs, so human chrome can never leak into machine output. */
export const headlessUi: Ui = {
  ...nibHeadless,

  // A headless run has the loop in the command instead: it emits a line per status change,
  // which is the same events without a thousand identical ones in a CI log.
  deployMonitor: () => Promise.resolve(),
  logs: () => {},
  logTail: () => Promise.resolve(),
  // A headless run takes one look and emits it instead; see `watchtower`.
  watchtower: () => Promise.resolve(),
}
