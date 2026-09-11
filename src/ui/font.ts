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
