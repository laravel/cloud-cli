/** Reading one stdin callback the way Ink hands it over, which is rarely one keypress. */

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * Graphemes, not code points: a pasted emoji must fold through a reducer as one keystroke, and
 * backspace must delete the whole cluster rather than half a surrogate pair.
 */
export const graphemes = (value: string): string[] =>
  [...SEGMENTER.segment(value)].map((segment) => segment.segment)

export type ModifierKey = { ctrl: boolean; meta: boolean }

/** One callback can carry several keystrokes; treating the chunk as one key drops the rest. */
export const keystrokes = (input: string, key: ModifierKey): string[] =>
  input.length > 1 && !key.ctrl && !key.meta ? graphemes(input) : [input]

/** The code point when the chunk is a single character, else undefined. */
export const codePoint = (input: string): number | undefined =>
  input.length === 1 ? input.codePointAt(0) : undefined

/**
 * Ink only parses a control character into `key.ctrl` when it arrives alone; coalesced with
 * anything else it comes through raw. Match the code point so both forms behave the same.
 */
export const ctrl = (input: string, key: ModifierKey, letter: string): boolean =>
  (key.ctrl && input === letter) || codePoint(input) === letter.codePointAt(0)! - 96

export const isCancel = (input: string, key: ModifierKey): boolean =>
  ctrl(input, key, 'c') || input.includes('\u0003')

/**
 * A pty translates CR to CR+LF, and when both land in one read Ink reports `\n` with no `return`
 * flag — so `key.return` alone silently drops the keypress.
 */
export const isEnter = (input: string, key: { return: boolean }): boolean =>
  key.return || input.includes('\r') || input.includes('\n')
