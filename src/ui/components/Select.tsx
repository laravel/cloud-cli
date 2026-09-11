import { Box, Text, useInput } from 'ink'
import { useState } from 'react'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import { ctrl, isCancel, isEnter, keystrokes, type ModifierKey } from '../keys.js'
import { clampIndex, thumbRow, windowFor, wrapIndex } from '../scroll.js'
import { truncate } from '../truncate.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Port of Laravel Prompts' `SelectPrompt`, styled as a `TitledBox`: the label sits in the top
 * border, the options inside, the hint or error below.
 */

export type SelectOption = { value: string; label: string }

export type SelectProps = {
  label: string
  options: readonly SelectOption[]
  defaultValue?: string
  hint?: string
  /** Right-aligned in the bottom border, the way `answered()` trails an identifier. */
  info?: string | undefined
  scroll?: number
  validate?: ((value: string) => string | undefined) | undefined
  width: number
  onSubmit: (value: string) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (label: string) => void
}

/** `\u203a \u25cf ` before the label, then the box's padding and right border after it. */
const CHROME = 6

type State = { highlighted: number; firstVisible: number; error: string }

type InputKey = ModifierKey & {
  upArrow: boolean
  downArrow: boolean
  leftArrow: boolean
  rightArrow: boolean
  pageUp: boolean
  pageDown: boolean
  tab: boolean
  shift: boolean
  return: boolean
}

export function Select({
  label,
  options,
  defaultValue,
  hint = '',
  info,
  scroll = 5,
  validate,
  width,
  onSubmit,
  onCancel,
}: SelectProps) {
  const count = options.length

  const [state, setState] = useState<State>(() => {
    const start = Math.max(
      0,
      options.findIndex((option) => option.value === defaultValue),
    )

    return { ...windowFor(start, 0, scroll), error: '' }
  })

  const { highlighted, firstVisible, error } = state

  const reduce = (current: State, input: string, key: InputKey): State => {
    const moveTo = (target: number): State => ({
      ...current,
      ...windowFor(clampIndex(target, count), current.firstVisible, scroll),
    })

    const step = (delta: number): State => ({
      ...current,
      ...windowFor(wrapIndex(current.highlighted + delta, count), current.firstVisible, scroll),
    })

    if (isEnter(input, key)) {
      const chosen = options[current.highlighted]

      if (chosen === undefined) {
        return { ...current, error: 'Required.' }
      }

      const failure = validate?.(chosen.value)

      if (failure !== undefined && failure !== '') {
        return { ...current, error: failure }
      }

      // Deferred: an updater must stay free of side effects.
      queueMicrotask(() => onSubmit(chosen.value))

      return current
    }

    if (
      key.upArrow ||
      key.leftArrow ||
      (key.tab && key.shift) ||
      ctrl(input, key, 'p') ||
      ctrl(input, key, 'b') ||
      input === 'k' ||
      input === 'h'
    ) {
      return step(-1)
    }

    if (
      key.downArrow ||
      key.rightArrow ||
      key.tab ||
      ctrl(input, key, 'n') ||
      ctrl(input, key, 'f') ||
      input === 'j' ||
      input === 'l'
    ) {
      return step(1)
    }

    if (key.pageUp) {
      return moveTo(current.highlighted - scroll)
    }

    if (key.pageDown) {
      return moveTo(current.highlighted + scroll)
    }

    if (ctrl(input, key, 'a')) {
      return moveTo(0)
    }

    if (ctrl(input, key, 'e')) {
      return moveTo(count - 1)
    }

    return current
  }

  useInput((input, key) => {
    if (isCancel(input, key)) {
      onCancel(options[state.highlighted]?.label ?? '')

      return
    }

    setState((current) =>
      keystrokes(input, key).reduce((next, keystroke) => reduce(next, keystroke, key), current),
    )
  })

  const visible = options.slice(firstVisible, firstVisible + scroll)
  const thumb = thumbRow(count, scroll, firstVisible)
  const failed = error !== ''

  const scrollable = thumb >= 0
  const labelWidth = width - CHROME - (scrollable ? 1 : 0)

  // The rail line lives inside the tree so clearing the prompt takes it away too. The hint and
  // error sit in their own gutter below the box, not inside it, or the `├` connector pins itself
  // to the message instead of the box's bottom border.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.dot}>
        <TitledBox
          title={label}
          footer={info}
          width={width}
          {...(failed ? { titleColor: 'yellow' } : {})}
        >
          {count === 0 ? (
            <Text dimColor>No options.</Text>
          ) : (
            visible.map((option, row) => {
              const isHighlighted = firstVisible + row === highlighted

              return (
                <Box key={option.value}>
                  {isHighlighted ? (
                    <Text color="cyan">{'\u203a \u25cf '}</Text>
                  ) : (
                    <Text dimColor>{'  \u25cb '}</Text>
                  )}
                  <Text dimColor={!isHighlighted}>{truncate(option.label, labelWidth)}</Text>
                  <Box flexGrow={1} />
                  {scrollable ? (
                    <Text color={row === thumb ? 'cyan' : RAIL_COLOR}>
                      {row === thumb ? '┃' : '│'}
                    </Text>
                  ) : null}
                  {/* The box's own padding, so the scrollbar reads as a line of its own. */}
                  <Text> </Text>
                </Box>
              )
            })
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
