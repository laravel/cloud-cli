/**
 * The timeline theme.
 *
 * Every block of output is prefixed with a three-character gutter: a status glyph on the first
 * line, a dim `│` on the rest. Blocks are separated by bare gutter lines and capped with a dim
 * `╰` while active. Ported from `app/Enums/TimelineSymbol.php` and `app/Prompts/Renderer.php`;
 * the colours were read off the shipped CLI's own output.
 */

export const SYMBOLS = {
  dot: '•',
  line: '│',
  pending: '◆',
  success: '✔',
  failure: '✘',
  warning: '▲',
  circle: '●',
  greaterThan: '>',
} as const

export type SymbolName = keyof typeof SYMBOLS

/** Matches `TimelineSymbol::color()`. */
export const SYMBOL_COLORS: Record<SymbolName, ThemeColor> = {
  dot: 'cyan',
  circle: 'cyan',
  greaterThan: 'cyan',
  line: 'gray',
  pending: 'yellow',
  warning: 'yellow',
  success: 'green',
  failure: 'red',
}

export type ThemeColor = 'cyan' | 'gray' | 'yellow' | 'green' | 'red'

/** Box borders render in bright black; the gutter bar and labels render dim. */
export const BORDER_COLOR = 'gray' as const

export const SPINNER_FRAMES = ['⠂', '⠒', '⠐', '⠰', '⠠', '⠤', '⠄', '⠆'] as const

/** How long each spinner frame is held, in milliseconds. Matches the PHP's 75ms loop. */
export const SPINNER_INTERVAL = 80

/** Total box width including borders. Keeps boxes to a common rhythm down the timeline. */
export const BOX_WIDTH = 64

export const OPEN_CAP = '╭'
export const CLOSE_CAP = '╰'
