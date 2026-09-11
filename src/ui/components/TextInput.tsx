import { Box, Text, useInput } from 'ink'
import { useState } from 'react'
import type { ReactNode } from 'react'
import stringWidth from 'string-width'
import { glyph } from '../glyphs.js'
import type { Edit, EditKey } from '../edit.js'
import { edit } from '../edit.js'
import { graphemes, isCancel, keystrokes } from '../keys.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Port of Laravel Prompts' `TextPrompt`, styled as a `TitledBox`: the label sits in the top
 * border, the value inside, the hint or error below.
 */

export type TextInputProps = {
  label: string
  /** Renders every grapheme as this character. The placeholder is never masked. */
  mask?: string | undefined
  placeholder?: string
  defaultValue?: string
  hint?: string
  /** `true` for the stock message, or the message itself. */
  required?: boolean | string
  /** Returns an error message, or undefined when the value is fine. */
  validate?: ((value: string) => string | undefined) | undefined
  transform?: ((value: string) => string) | undefined
  /**
   * Claims a key before the editing keys see it, so a variant can add its own. Return the new
   * value and cursor, or null to let the normal handling run.
   */
  onKey?: ((current: Edit, input: string, key: InputKey) => Edit | null) | undefined
  /** Right-aligned on the value row, given the current value so it can react to it. */
  trailing?: ((value: string) => ReactNode) | undefined
  width: number
  onSubmit: (value: string) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (value: string) => void
}

/** The trailing decoration's own columns, plus a gap so it never touches the value. */
const TRAILING = 3

/**
 * The value with an inverse block where the cursor is, trimmed to fit with `…` on whichever side
 * ran out of room. Measured in display width so a wide character doesn't overflow the box.
 */
export function ValueWithCursor({
  value,
  cursor,
  placeholder,
  maxWidth,
  mask,
}: {
  value: string
  cursor: number
  placeholder: string
  maxWidth: number
  mask?: string | undefined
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

  const characters = mask === undefined ? graphemes(value) : graphemes(value).map(() => mask)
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

type State = Edit & { error: string; validated: boolean }

export type InputKey = EditKey & {
  upArrow: boolean
  downArrow: boolean
  return: boolean
  escape: boolean
}

export function TextInput({
  label,
  mask,
  placeholder = '',
  defaultValue = '',
  hint = '',
  required = false,
  validate,
  transform,
  onKey,
  trailing,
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
    const next = onKey?.(current, input, key) ?? edit(current, input, key)

    if (next === null) {
      return current
    }

    return { ...current, ...next, error: current.validated ? check(next.value) : current.error }
  }

  useInput((input, key) => {
    if (isCancel(input, key)) {
      onCancel(state.value)

      return
    }

    setState((current) => {
      const chunk = keystrokes(input, key)
      let next = current

      for (const keystroke of chunk) {
        // Enter is checked per keystroke, not per chunk: typing a character and pressing return
        // quickly delivers them together, and testing the whole chunk submits without the
        // character ever reaching the value.
        const isEnter =
          keystroke === '\r' || keystroke === '\n' || (chunk.length === 1 && key.return)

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
          <Box>
            <ValueWithCursor
              value={state.value}
              cursor={state.cursor}
              placeholder={placeholder}
              maxWidth={width - 4 - (trailing === undefined ? 0 : TRAILING)}
              mask={mask}
            />
            {trailing === undefined ? null : (
              <>
                <Box flexGrow={1} />
                {trailing(state.value)}
              </>
            )}
          </Box>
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
