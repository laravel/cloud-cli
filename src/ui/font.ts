import stringWidth from 'string-width'
import { COMPUTER } from './fonts/computer.js'
import { graphemes } from './keys.js'

/**
 * The ASCII face used by `slideIn`.
 *
 * The format is the project's own, not FIGlet: fixed-height blocks separated by a blank line, in
 * the order of `CHARACTERS`. That is why `figlet` and `ink-big-text` are no use here — they would
 * change the glyphs, and the animation is keyed to their exact widths.
 */

const CHARACTERS = graphemes('ABCDEFGHIJKLMNOPQRSTUVWXYZ!?:')

export type Font = {
  height: number
  glyphs: ReadonlyMap<string, readonly string[]>
}

export function loadFont(source = COMPUTER): Font {
  const lines = source.split('\n')
  const height = lines.findIndex((line) => line.trim() === '')
  const glyphs = new Map<string, readonly string[]>()

  for (const [index, character] of CHARACTERS.entries()) {
    const start = index * (height + 1)
    const block = lines.slice(start, start + height)

    if (block.length < height) {
      break
    }

    // Padded to one column past the widest line, which is the space between letters.
    const width = Math.max(...block.map((line) => stringWidth(line))) + 1

    glyphs.set(
      character,
      block.map((line) => line + ' '.repeat(Math.max(0, width - stringWidth(line)))),
    )
  }

  glyphs.set(
    ' ',
    Array.from({ length: height }, () => '  '),
  )

  return { height, glyphs }
}

/** `*` marks emphasis and has no glyph, so it costs nothing here either. */
const messageWidth = (message: string, font: Font): number =>
  graphemes(message.toUpperCase()).reduce(
    (total, character) => total + stringWidth(font.glyphs.get(character)?.[0] ?? ''),
    0,
  )

/**
 * The face, or null when `message` will not fit in `available` columns.
 *
 * Nothing is drawn in that case. A glyph row that wraps is not a smaller message, it is six rows
 * of rubble, and the art is decoration — the command it announces reads the same without it. A
 * 3x5 face was tried as a fallback and dropped: at three columns a letter the glyphs stop being
 * readable, which is a worse answer than no art.
 */
export function fontFor(message: string, available: number): Font | null {
  const font = loadFont()

  return messageWidth(message, font) <= available ? font : null
}
