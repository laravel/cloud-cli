import { Box, Text, useInput } from 'ink'
import { useState } from 'react'
import type { Edit, EditKey } from '../edit.js'
import { edit } from '../edit.js'
import { glyph } from '../glyphs.js'
import { ctrl, graphemes, isCancel, isEnter, keystrokes } from '../keys.js'
import { truncate } from '../truncate.js'
import { wrapIndex } from '../scroll.js'
import { Gutter } from './Gutter.js'
import { ValueWithCursor } from './TextInput.js'
import { TitledBox } from './TitledBox.js'

/**
 * Port of Laravel Prompts' `AutoCompletePrompt`: a text input that shows the rest of its best
 * match as dim ghost text. There is no dropdown — up and down cycle which match is being
 * suggested, tab or right accepts it.
 */

export type AutoCompleteProps = {
  label: string
  /** A list, matched on prefix, or a function given what has been typed so far. */
  options: readonly string[] | ((value: string) => readonly string[])
  placeholder?: string
  defaultValue?: string
  hint?: string
  /** `true` for the stock message, or the message itself. */
  required?: boolean | string
  validate?: ((value: string) => string | undefined) | undefined
  transform?: ((value: string) => string) | undefined
  width: number
  onSubmit: (value: string) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (value: string) => void
}

/** The box's padding and right border. */
const CHROME = 2

type State = Edit & { highlighted: number; error: string; validated: boolean }

type InputKey = EditKey & {
  upArrow: boolean
  downArrow: boolean
  tab: boolean
  return: boolean
}

export function AutoComplete({
  label,
  options,
  placeholder = '',
  defaultValue = '',
  hint = '',
  required = false,
  validate,
  transform,
  width,
  onSubmit,
  onCancel,
}: AutoCompleteProps) {
  const [state, setState] = useState<State>({
    value: defaultValue,
    cursor: graphemes(defaultValue).length,
    highlighted: 0,
    error: '',
    validated: false,
  })

  const { value, cursor, highlighted, error } = state

  const matchesFor = (candidate: string): readonly string[] => {
    if (typeof options === 'function') {
      return options(candidate)
    }

    return options.filter((option) => option.toLowerCase().startsWith(candidate.toLowerCase()))
  }

  /**
   * What is left of the match once what has been typed is taken off it. Guarded on the prefix:
   * a callback is free to return things that do not start with the query, and slicing those
   * blind would show nonsense.
   */
  const ghostFor = (candidate: string, index: number): string => {
    if (candidate === '') {
      return ''
    }

    const match = matchesFor(candidate)[index] ?? ''

    if (
      !match.toLowerCase().startsWith(candidate.toLowerCase()) ||
      match.length <= candidate.length
    ) {
      return ''
    }

    return match.slice(candidate.length)
  }

  const check = (candidate: string): string => {
    const transformed = transform ? transform(candidate) : candidate

    if (required !== false && transformed.trim() === '') {
      return typeof required === 'string' && required.length > 0 ? required : 'Required.'
    }

    return validate?.(transformed) ?? ''
  }

  const atEnd = (current: State): boolean => current.cursor >= graphemes(current.value).length

  const accept = (current: State): State => {
    const ghost = ghostFor(current.value, current.highlighted)

    if (ghost === '') {
      return current
    }

    const accepted = current.value + ghost

    return { ...current, value: accepted, cursor: graphemes(accepted).length, highlighted: 0 }
  }

  const reduce = (current: State, input: string, key: InputKey): State => {
    if (isEnter(input, key)) {
      const failure = check(current.value)

      if (failure !== '') {
        return { ...current, error: failure, validated: true }
      }

      // Deferred: an updater must stay free of side effects.
      queueMicrotask(() => onSubmit(transform ? transform(current.value) : current.value))

      return current
    }

    const count = matchesFor(current.value).length

    if (key.upArrow) {
      return { ...current, highlighted: wrapIndex(current.highlighted - 1, count) }
    }

    if (key.downArrow) {
      return { ...current, highlighted: wrapIndex(current.highlighted + 1, count) }
    }

    // Tab and right only accept the suggestion from the end of the line; mid-line they are
    // ordinary editing keys.
    if ((key.tab || key.rightArrow || ctrl(input, key, 'f')) && atEnd(current)) {
      return accept(current)
    }

    const edited = edit(current, input, key)

    if (edited === null) {
      return current
    }

    return {
      ...current,
      ...edited,
      highlighted: 0,
      error: current.validated ? check(edited.value) : current.error,
    }
  }

  useInput((input, key) => {
    if (isCancel(input, key)) {
      onCancel(state.value)

      return
    }

    setState((current) =>
      keystrokes(input, key).reduce((next, keystroke) => reduce(next, keystroke, key), current),
    )
  })

  const failed = error !== ''
  const maxWidth = width - CHROME
  const ghost = ghostFor(value, highlighted)
  const showGhostCursor = ghost !== '' && cursor >= graphemes(value).length

  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.dot}>
        <TitledBox title={label} width={width} {...(failed ? { titleColor: 'yellow' } : {})}>
          {showGhostCursor ? (
            /* At the end of the line the cursor sits on the first ghost character, so the
               suggestion reads as one continuous word rather than a block and then more text. */
            <Text>
              {truncate(value, maxWidth)}
              <Text inverse>{graphemes(ghost)[0] ?? ' '}</Text>
              <Text dimColor>{graphemes(ghost).slice(1).join('')}</Text>
            </Text>
          ) : (
            <Box>
              <ValueWithCursor
                value={value}
                cursor={cursor}
                placeholder={placeholder}
                maxWidth={maxWidth}
              />
              <Text dimColor>{ghost}</Text>
            </Box>
          )}
        </TitledBox>
      </Gutter>
      {failed ? (
        <Gutter>
          <Text color="yellow">{error}</Text>
        </Gutter>
      ) : null}
      {!failed && hint !== '' ? (
        <Gutter>
          <Text dimColor>{hint}</Text>
        </Gutter>
      ) : null}
    </Box>
  )
}
