import { Box, Text, useInput } from 'ink'
import { useState } from 'react'
import { glyph } from '../glyphs.js'
import { ctrl, isCancel, isEnter, keystrokes } from '../keys.js'
import type { Info, NavigationKey, Option } from '../options.js'
import { infoText, navigate, OptionRow, optionLabelWidth } from '../options.js'
import { thumbRow, windowFor } from '../scroll.js'
import { truncate } from '../truncate.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Port of Laravel Prompts' `SelectPrompt`, styled as a `TitledBox`: the label sits in the top
 * border, the options inside, the hint or error below.
 */

export type SelectOption = Option

export type SelectProps = {
  label: string
  options: readonly SelectOption[]
  defaultValue?: string
  hint?: string
  /** Right-aligned in the bottom border. A function is given the highlighted option. */
  info?: Info<SelectOption | undefined>
  scroll?: number
  validate?: ((value: string) => string | undefined) | undefined
  width: number
  onSubmit: (value: string) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (label: string) => void
}

type State = { highlighted: number; firstVisible: number; error: string }

type InputKey = NavigationKey & { return: boolean }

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

    if (ctrl(input, key, 'a')) {
      return { ...current, ...windowFor(0, current.firstVisible, scroll) }
    }

    if (ctrl(input, key, 'e')) {
      return { ...current, ...windowFor(count - 1, current.firstVisible, scroll) }
    }

    const moved = navigate(current, input, key, count, scroll)

    return moved === null ? current : { ...current, ...moved }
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
  const labelWidth = optionLabelWidth(width, thumb >= 0)

  // The rail line lives inside the tree so clearing the prompt takes it away too. The hint and
  // error sit in their own gutter below the box, not inside it, or the `├` connector pins itself
  // to the message instead of the box's bottom border.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.dot}>
        <TitledBox
          title={label}
          footer={infoText(info, options[highlighted])}
          width={width}
          {...(failed ? { titleColor: 'yellow' } : {})}
        >
          {count === 0 ? (
            <Text dimColor>No options.</Text>
          ) : (
            visible.map((option, row) => {
              const isHighlighted = firstVisible + row === highlighted

              return (
                <OptionRow key={option.value} row={row} thumb={thumb}>
                  {isHighlighted ? (
                    <Text color="cyan">{'› ● '}</Text>
                  ) : (
                    <Text dimColor>{'  ○ '}</Text>
                  )}
                  <Text dimColor={!isHighlighted}>{truncate(option.label, labelWidth)}</Text>
                </OptionRow>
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
