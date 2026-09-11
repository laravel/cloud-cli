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
import { thumbRow } from '../scroll.js'
import { truncate } from '../truncate.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Port of Laravel Prompts' `MultiSelectPrompt`. Space toggles the highlighted option, Ctrl-A
 * toggles them all, enter submits.
 */

export type MultiSelectOption = Option

export type MultiSelectProps = {
  label: string
  options: readonly MultiSelectOption[]
  defaultValues?: readonly string[]
  hint?: string
  /** Right-aligned in the bottom border. A function is given the ticked options. */
  info?: Info<readonly MultiSelectOption[]>
  scroll?: number
  /** `/` filters the options in place. Off by default: it costs a line and has to be discovered. */
  searchable?: boolean
  /** `true` for the stock message, or the message itself. */
  required?: boolean | string
  validate?: ((values: readonly string[]) => string | undefined) | undefined
  width: number
  onSubmit: (values: readonly string[]) => void
  /** Ctrl-C. Ends the run rather than handing values back. */
  onCancel: (labels: readonly string[]) => void
}

type State = {
  highlighted: number
  firstVisible: number
  /** A set, so toggling stays O(1) and the order of `options` is what decides output order. */
  selected: ReadonlySet<string>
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

/**
 * Cyan is the colour of what you have taken, so a selected box stays cyan wherever the cursor is.
 * An unselected box is plain under the cursor and dim at rest.
 */
function Mark({ selected, highlighted }: { selected: boolean; highlighted: boolean }) {
  if (selected) {
    return <Text color="cyan">{'\u25fc '}</Text>
  }

  if (highlighted) {
    return <Text>{'\u25fb '}</Text>
  }

  return <Text dimColor>{'\u25fb '}</Text>
}

/** Selection order is ignored: values come back in the order they were offered. */
const chosen = (options: readonly Option[], selected: ReadonlySet<string>): Option[] =>
  options.filter((option) => selected.has(option.value))

export function MultiSelect({
  label,
  options,
  defaultValues = [],
  hint = '',
  info,
  scroll = 5,
  searchable = false,
  required = false,
  validate,
  width,
  onSubmit,
  onCancel,
}: MultiSelectProps) {
  const [state, setState] = useState<State>({
    highlighted: 0,
    firstVisible: 0,
    selected: new Set(defaultValues),
    error: '',
    searching: false,
    query: '',
  })

  const { highlighted, firstVisible, selected, error, searching, query } = state
  const filtered = filterOptions(options, query)

  const check = (values: readonly string[]): string => {
    if (required !== false && values.length === 0) {
      return typeof required === 'string' && required.length > 0 ? required : 'Required.'
    }

    return validate?.(values) ?? ''
  }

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

      // Space is a character while searching, not a toggle.
      if (input !== '' && !key.ctrl && !key.meta) {
        return { ...atTop, query: current.query + input }
      }

      return current
    }

    if (searchable && input === '/') {
      return { ...atTop, searching: true, query: '' }
    }

    if (isEnter(input, key)) {
      const values = chosen(options, current.selected).map((option) => option.value)
      const failure = check(values)

      if (failure !== '') {
        return { ...current, error: failure }
      }

      // Deferred: an updater must stay free of side effects.
      queueMicrotask(() => onSubmit(values))

      return current
    }

    if (input === ' ') {
      const option = visible[current.highlighted]

      if (option === undefined) {
        return current
      }

      const selected = new Set(current.selected)

      if (!selected.delete(option.value)) {
        selected.add(option.value)
      }

      return { ...current, selected, error: '' }
    }

    // Toggling all applies to what is on screen, so a filter narrows what it reaches.
    if (ctrl(input, key, 'a')) {
      const every = visible.every((option) => current.selected.has(option.value))
      const selected = new Set(current.selected)

      for (const option of visible) {
        if (every) {
          selected.delete(option.value)
        } else {
          selected.add(option.value)
        }
      }

      return { ...current, selected, error: '' }
    }

    const moved = navigate(current, input, key, count, scroll)

    return moved === null ? current : { ...current, ...moved }
  }

  useInput((input, key) => {
    if (isCancel(input, key)) {
      onCancel(chosen(options, state.selected).map((option) => option.label))

      return
    }

    setState((current) =>
      keystrokes(input, key).reduce((next, keystroke) => reduce(next, keystroke, key), current),
    )
  })

  const picked = chosen(options, selected)
  const visible = filtered.slice(firstVisible, firstVisible + scroll)
  const thumb = thumbRow(filtered.length, scroll, firstVisible)
  const failed = error !== ''
  const labelWidth = optionLabelWidth(width, thumb >= 0)

  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.dot}>
        <TitledBox
          title={label}
          footer={infoText(info, picked) ?? `${selected.size} selected`}
          width={width}
          {...(failed ? { titleColor: 'yellow' } : {})}
        >
          {searchable ? <SearchRow query={query} active={searching} /> : null}
          {filtered.length === 0 ? (
            <Text dimColor>{query === '' ? 'No options.' : 'No results.'}</Text>
          ) : (
            visible.map((option, row) => {
              const isHighlighted = !searching && firstVisible + row === highlighted
              const isSelected = selected.has(option.value)

              return (
                <OptionRow key={option.value} row={row} thumb={thumb}>
                  {isHighlighted ? <Text color="cyan">{'\u203a '}</Text> : <Text>{'  '}</Text>}
                  <Mark selected={isSelected} highlighted={isHighlighted} />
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
