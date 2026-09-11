import { Box, Text, useInput } from 'ink'
import { useState } from 'react'
import { glyph } from '../glyphs.js'
import { isCancel, isEnter, keystrokes } from '../keys.js'
import type { Info, NavigationKey } from '../options.js'
import { infoText, navigate } from '../options.js'
import { truncate } from '../truncate.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Port of Laravel Prompts' `ConfirmPrompt`: two options on one row. `y` and `n` answer outright,
 * everything that moves a cursor toggles.
 */

export type ConfirmProps = {
  label: string
  defaultValue?: boolean
  yes?: string
  no?: string
  hint?: string
  /** Right-aligned in the bottom border. A function is given the current answer. */
  info?: Info<boolean>
  /** `true` for the stock message, or the message itself. Rejects "no", never "yes". */
  required?: boolean | string
  validate?: ((value: boolean) => string | undefined) | undefined
  width: number
  onSubmit: (value: boolean) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (label: string) => void
}

/** `● ` twice, the ` / ` between them, and the box's padding and right border. */
const CHROME = 9

type State = { confirmed: boolean; error: string }

type InputKey = NavigationKey & { return: boolean }

export function Confirm({
  label,
  defaultValue = true,
  yes = 'Yes',
  no = 'No',
  hint = '',
  info,
  required = false,
  validate,
  width,
  onSubmit,
  onCancel,
}: ConfirmProps) {
  const [state, setState] = useState<State>({ confirmed: defaultValue, error: '' })
  const { confirmed, error } = state

  const check = (value: boolean): string => {
    if (required !== false && !value) {
      return typeof required === 'string' && required.length > 0 ? required : 'Required.'
    }

    return validate?.(value) ?? ''
  }

  const reduce = (current: State, input: string, key: InputKey): State => {
    if (isEnter(input, key)) {
      const failure = check(current.confirmed)

      if (failure !== '') {
        return { ...current, error: failure }
      }

      // Deferred: an updater must stay free of side effects.
      queueMicrotask(() => onSubmit(current.confirmed))

      return current
    }

    if (input === 'y') {
      return { confirmed: true, error: '' }
    }

    if (input === 'n') {
      return { confirmed: false, error: '' }
    }

    // Two options, so any step lands on the other one. `h`/`l` and `j`/`k` toggle for free.
    const moved = navigate(
      { highlighted: current.confirmed ? 0 : 1, firstVisible: 0 },
      input,
      key,
      2,
      2,
    )

    if (moved === null) {
      return current
    }

    return { confirmed: moved.highlighted === 0, error: '' }
  }

  useInput((input, key) => {
    if (isCancel(input, key)) {
      onCancel(state.confirmed ? yes : no)

      return
    }

    setState((current) =>
      keystrokes(input, key).reduce((next, keystroke) => reduce(next, keystroke, key), current),
    )
  })

  const failed = error !== ''
  const labelWidth = Math.floor((width - CHROME) / 2)
  const yesLabel = truncate(yes, labelWidth)
  const noLabel = truncate(no, labelWidth)

  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.dot}>
        <TitledBox
          title={label}
          footer={infoText(info, confirmed)}
          width={width}
          {...(failed ? { titleColor: 'yellow' } : {})}
        >
          <Box>
            {confirmed ? (
              <>
                <Text color="cyan">{'● '}</Text>
                <Text>{yesLabel}</Text>
                <Text dimColor>{` / ○ ${noLabel}`}</Text>
              </>
            ) : (
              <>
                <Text dimColor>{`○ ${yesLabel} / `}</Text>
                <Text color="cyan">{'● '}</Text>
                <Text>{noLabel}</Text>
              </>
            )}
          </Box>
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
