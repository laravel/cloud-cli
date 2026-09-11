import { Text, useInput } from 'ink'
import { useState } from 'react'
import stringWidth from 'string-width'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Port of Laravel Prompts' `TextPrompt`, styled as a `TitledBox`: the label sits in the top
 * border, the value inside, the hint or error below.
 */

export type TextInputProps = {
  label: string
  placeholder?: string
  defaultValue?: string
  hint?: string
  /** `true` for the stock message, or the message itself. */
  required?: boolean | string
  /** Returns an error message, or undefined when the value is fine. */
  validate?: ((value: string) => string | undefined) | undefined
  transform?: ((value: string) => string) | undefined
  width: number
  onSubmit: (value: string) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (value: string) => void
}

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

const graphemes = (value: string): string[] =>
  [...SEGMENTER.segment(value)].map((segment) => segment.segment)

/** Letters and numbers make a word; punctuation breaks one, so `a.b` deletes in two steps. */
const WORD = /[\p{L}\p{M}\p{N}]+/gu

function wordStartBefore(value: string, cursor: number): number {
  const before = [...graphemes(value)].slice(0, cursor).join('')

  if (before === '') {
    return 0
  }

  let start = 0

  for (const match of before.matchAll(WORD)) {
    start = graphemes(before.slice(0, match.index)).length
  }

  return start
}

/**
 * The value with an inverse block where the cursor is, trimmed to fit with `…` on whichever side
 * ran out of room. Measured in display width so a wide character doesn't overflow the box.
 */
export function ValueWithCursor({
  value,
  cursor,
  placeholder,
  maxWidth,
}: {
  value: string
  cursor: number
  placeholder: string
  maxWidth: number
}) {
  if (value === '') {
    const [head = ' ', ...rest] = graphemes(placeholder.length > 0 ? placeholder : ' ')

    return (
      <Text dimColor>
        <Text inverse>{head}</Text>
        {rest.join('')}
      </Text>
    )
  }

  const characters = graphemes(value)
  const current = characters[cursor] ?? ' '
  let before = characters.slice(0, cursor).join('')
  let after = characters.slice(cursor + 1).join('')
  let trimmedBefore = false
  let trimmedAfter = false

  while (stringWidth(before + current + after) > maxWidth && before.length > 0) {
    before = graphemes(before).slice(1).join('')
    trimmedBefore = true
  }

  while (stringWidth(before + current + after) > maxWidth && after.length > 0) {
    after = graphemes(after).slice(0, -1).join('')
    trimmedAfter = true
  }

  return (
    <Text>
      {trimmedBefore ? <Text dimColor>…</Text> : null}
      {before}
      <Text inverse>{current}</Text>
      {after}
      {trimmedAfter ? <Text dimColor>…</Text> : null}
    </Text>
  )
}

type State = { value: string; cursor: number; error: string; validated: boolean }

type InputKey = {
  leftArrow: boolean
  rightArrow: boolean
  backspace: boolean
  delete: boolean
  return: boolean
  escape: boolean
  ctrl: boolean
  meta: boolean
}

export function TextInput({
  label,
  placeholder = '',
  defaultValue = '',
  hint = '',
  required = false,
  validate,
  transform,
  width,
  onSubmit,
  onCancel,
}: TextInputProps) {
  const [state, setState] = useState<State>({
    value: defaultValue,
    cursor: graphemes(defaultValue).length,
    error: '',
    validated: false,
  })

  const check = (value: string): string => {
    const candidate = transform ? transform(value) : value

    if (required !== false && candidate.trim() === '') {
      return typeof required === 'string' && required.length > 0 ? required : 'Required.'
    }

    return validate?.(candidate) ?? ''
  }

  const reduce = (current: State, input: string, key: InputKey): State => {
    const characters = graphemes(current.value)
    const insert = (at: number, text: string): State => ({
      ...current,
      value: characters.slice(0, at).join('') + text + characters.slice(at).join(''),
      cursor: at + graphemes(text).length,
      error: current.validated
        ? check(characters.slice(0, at).join('') + text + characters.slice(at).join(''))
        : current.error,
    })

    // Ink only parses a control character into `key.ctrl` when it arrives alone; coalesced with
    // anything else it comes through raw. Match the code point so both forms behave the same.
    const control = input.length === 1 ? input.codePointAt(0) : undefined
    const ctrl = (letter: string): boolean =>
      (key.ctrl && input === letter) || control === letter.codePointAt(0)! - 96

    if (key.leftArrow || ctrl('b')) {
      return { ...current, cursor: Math.max(0, current.cursor - 1) }
    }

    if (key.rightArrow || ctrl('f')) {
      return { ...current, cursor: Math.min(characters.length, current.cursor + 1) }
    }

    if (ctrl('a')) {
      return { ...current, cursor: 0 }
    }

    if (ctrl('e')) {
      return { ...current, cursor: characters.length }
    }

    // Ctrl-W deletes the word before the cursor. Option-Backspace would too, but Ink reports it
    // as a plain delete with no meta flag, so it cannot be told apart from forward-delete.
    if (ctrl('w')) {
      const start = wordStartBefore(current.value, current.cursor)

      return {
        ...current,
        value: characters.slice(0, start).join('') + characters.slice(current.cursor).join(''),
        cursor: start,
      }
    }

    if (key.backspace || control === 0x7f || control === 0x08) {
      if (current.cursor === 0) {
        return current
      }

      return {
        ...current,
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
      return current
    }

    return insert(current.cursor, input)
  }

  useInput((input, key) => {
    if ((key.ctrl && input === 'c') || input.includes('\u0003')) {
      onCancel(state.value)

      return
    }

    setState((current) => {
      const keystrokes = input.length > 1 && !key.ctrl && !key.meta ? graphemes(input) : [input]
      let next = current

      for (const keystroke of keystrokes) {
        // Enter is checked per keystroke, not per chunk: typing a character and pressing return
        // quickly delivers them together, and testing the whole chunk submits without the
        // character ever reaching the value.
        const isEnter =
          keystroke === '\r' || keystroke === '\n' || (keystrokes.length === 1 && key.return)

        if (!isEnter) {
          next = reduce(next, keystroke, key)
          continue
        }

        const error = check(next.value)

        if (error === '') {
          const submitted = transform ? transform(next.value) : next.value

          queueMicrotask(() => onSubmit(submitted))

          return next
        }

        next = { ...next, error, validated: true }
      }

      return next
    })
  })

  const failed = state.error !== ''

  // The rail line lives inside the tree so clearing the input takes it away too. The hint and
  // error sit in their own gutter below the box, not inside it, or the `├` connector pins itself
  // to the message instead of the box's bottom border.
  return (
    <>
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.dot}>
        <TitledBox title={label} width={width} {...(failed ? { titleColor: 'yellow' } : {})}>
          <ValueWithCursor
            value={state.value}
            cursor={state.cursor}
            placeholder={placeholder}
            maxWidth={width - 4}
          />
        </TitledBox>
      </Gutter>
      {failed ? (
        <Gutter>
          <Text color="yellow">{state.error}</Text>
        </Gutter>
      ) : null}
      {!failed && hint !== '' ? (
        <Gutter>
          <Text dimColor>{hint}</Text>
        </Gutter>
      ) : null}
    </>
  )
}
