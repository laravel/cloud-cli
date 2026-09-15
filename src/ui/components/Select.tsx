import { Box, Text, useInput } from 'ink'
import { useState } from 'react'
import { glyph } from '../glyphs.js'
import { ctrl, graphemes, isCancel, isEnter, keystrokes } from '../keys.js'
import type { Info, NavigationKey, Option } from '../options.js'
import {
  filterOptions,
  infoText,
  navigate,
  OptionRow,
  optionLabelWidth,
  SearchRow,
} from '../options.js'
import { thumbRow, windowFor } from '../scroll.js'
import { truncate } from '../truncate.js'
import { STOCK_REQUIRED } from '../validate.js'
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
  /** `/` filters the options in place. Off by default: it costs a line and has to be discovered. */
  searchable?: boolean
  validate?: ((value: string) => string | undefined) | undefined
  width: number
  onSubmit: (value: string) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (label: string) => void
}

type State = {
  highlighted: number
  firstVisible: number
  error: string
  searching: boolean
  query: string
}

type InputKey = NavigationKey & {
  return: boolean
  escape: boolean
  backspace: boolean
  delete: boolean
}

export function Select({
  label,
  options,
  defaultValue,
  hint = '',
  info,
  scroll = 5,
  searchable = false,
  validate,
  width,
  onSubmit,
  onCancel,
}: SelectProps) {
  const [state, setState] = useState<State>(() => {
    const start = Math.max(
      0,
      options.findIndex((option) => option.value === defaultValue),
    )

    return { ...windowFor(start, 0, scroll), error: '', searching: false, query: '' }
  })

  const { highlighted, firstVisible, error, searching, query } = state
  const filtered = filterOptions(options, query)

  const reduce = (current: State, input: string, key: InputKey): State => {
    const visible = filterOptions(options, current.query)
    const count = visible.length
    const atTop = { ...current, highlighted: 0, firstVisible: 0 }

    if (current.searching) {
      if (isEnter(input, key)) {
        return { ...atTop, searching: false }
      }

      if (key.escape) {
        return { ...atTop, searching: false, query: '' }
      }

      if (key.backspace || key.delete) {
        return { ...atTop, query: graphemes(current.query).slice(0, -1).join('') }
      }

      if (input !== '' && !key.ctrl && !key.meta) {
        return { ...atTop, query: current.query + input }
      }

      return current
    }

    if (searchable && input === '/') {
      return { ...atTop, searching: true, query: '' }
    }

    if (isEnter(input, key)) {
      const chosen = visible[current.highlighted]

      if (chosen === undefined) {
        return { ...current, error: STOCK_REQUIRED }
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
      onCancel(filtered[state.highlighted]?.label ?? '')

      return
    }

    setState((current) =>
      keystrokes(input, key).reduce((next, keystroke) => reduce(next, keystroke, key), current),
    )
  })

  const visible = filtered.slice(firstVisible, firstVisible + scroll)
  const thumb = thumbRow(filtered.length, scroll, firstVisible)
  const failed = error !== ''
  const labelWidth = optionLabelWidth(width, thumb >= 0)

  // The rail line lives inside the tree so clearing the prompt takes it away too. The hint and
  // error sit in their own gutter below the box, not inside it, or the `├` connector pins itself
  // to the message instead of the box's bottom border.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.pending}>
        <TitledBox
          title={label}
          footer={infoText(info, options[highlighted])}
          width={width}
          {...(failed ? { titleColor: 'yellow' } : {})}
        >
          {searchable ? <SearchRow query={query} active={searching} /> : null}
          {filtered.length === 0 ? (
            <Text dimColor>{query === '' ? 'No options.' : 'No results.'}</Text>
          ) : (
            visible.map((option, row) => {
              const isHighlighted = firstVisible + row === highlighted

              return (
                <OptionRow key={option.value} row={row} thumb={thumb}>
                  {isHighlighted && !searching ? (
                    <Text color="cyan">{'› ● '}</Text>
                  ) : (
                    <Text dimColor>{'  ○ '}</Text>
                  )}
                  <Text dimColor={!isHighlighted || searching}>
                    {truncate(option.label, labelWidth)}
                  </Text>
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
