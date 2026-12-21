import { headlessUi as batonHeadless } from '@laravel/baton/headless'

/**
 * The human-output surface, taken straight from the module that implements it rather than
 * restated here — restating it meant every new prompt had to be declared twice, and they drifted.
 *
 * `typeof import` is erased, so naming the module costs nothing at runtime and JSON runs still
 * never load the UI layer. The whole module rather than a list of names on purpose: a new export belongs to
 * the surface by default, and this file stops compiling until it has a no-op.
 */
export type Ui = typeof import('./output.js')

/** Handed back on JSON runs, so human chrome can never leak into machine output. */
export const headlessUi: Ui = {
  ...batonHeadless,

  // A headless run has the loop in the command instead: it emits a line per status change,
  // which is the same events without a thousand identical ones in a CI log.
  daydream: () => Promise.resolve(),
  deployMonitor: () => Promise.resolve(),
  // A headless run emits the search or the page instead.
  docs: () => Promise.resolve(undefined),
  logs: () => {},
  logTail: () => Promise.resolve(),
  // Nobody to paste a URL, so only the callback can answer.
  signIn: ({ callback }) => callback(new AbortController().signal),
  // A headless run takes one look and emits it instead; see `watchtower`.
  watchtower: () => Promise.resolve(),
}
