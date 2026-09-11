import { codePoint, ctrl, graphemes, type ModifierKey } from './keys.js'

/** Editing a single line of text, shared by `TextInput` and the query line of `Search`. */

export type Edit = { value: string; cursor: number }

export type EditKey = ModifierKey & {
  leftArrow: boolean
  rightArrow: boolean
  backspace: boolean
  delete: boolean
}

/** Letters and numbers make a word; punctuation breaks one, so `a.b` deletes in two steps. */
const WORD = /[\p{L}\p{M}\p{N}]+/gu

function wordStartBefore(value: string, cursor: number): number {
  const before = graphemes(value).slice(0, cursor).join('')

  if (before === '') {
    return 0
  }

  let start = 0

  for (const match of before.matchAll(WORD)) {
    start = graphemes(before.slice(0, match.index)).length
  }

  return start
}

/** Applies one keystroke. Returns null when it is not an edit, so a caller can claim it. */
export function edit(current: Edit, input: string, key: EditKey): Edit | null {
  const characters = graphemes(current.value)
  const control = codePoint(input)

  if (key.leftArrow || ctrl(input, key, 'b')) {
    return { ...current, cursor: Math.max(0, current.cursor - 1) }
  }

  if (key.rightArrow || ctrl(input, key, 'f')) {
    return { ...current, cursor: Math.min(characters.length, current.cursor + 1) }
  }

  if (ctrl(input, key, 'a')) {
    return { ...current, cursor: 0 }
  }

  if (ctrl(input, key, 'e')) {
    return { ...current, cursor: characters.length }
  }

  // Ctrl-W deletes the word before the cursor. Option-Backspace would too, but Ink reports it as
  // a plain delete with no meta flag, so it cannot be told apart from forward-delete.
  if (ctrl(input, key, 'w')) {
    const start = wordStartBefore(current.value, current.cursor)

    return {
      value: characters.slice(0, start).join('') + characters.slice(current.cursor).join(''),
      cursor: start,
    }
  }

  if (key.backspace || control === 0x7f || control === 0x08) {
    if (current.cursor === 0) {
      return current
    }

    return {
      value:
        characters.slice(0, current.cursor - 1).join('') +
        characters.slice(current.cursor).join(''),
      cursor: current.cursor - 1,
    }
  }

  if (key.delete) {
    return {
      ...current,
      value:
        characters.slice(0, current.cursor).join('') +
        characters.slice(current.cursor + 1).join(''),
    }
  }

  if (input === '' || key.meta || (control !== undefined && control < 32)) {
    return null
  }

  return {
    value:
      characters.slice(0, current.cursor).join('') +
      input +
      characters.slice(current.cursor).join(''),
    cursor: current.cursor + graphemes(input).length,
  }
}
