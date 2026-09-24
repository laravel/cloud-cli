import { Box, useInput } from 'ink'
import { Text } from './Text.js'
import { useState } from 'react'
import type { Edit, EditKey } from '../edit.js'
import { edit } from '../edit.js'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import { ctrl, graphemes, isCancel, keystrokes } from '../keys.js'
import { thumbRow, windowFor } from '../scroll.js'
import { rowAt, wrapLines } from '../wrap.js'
import type { RequiredOption } from '../validate.js'
import { blankText, validator } from '../validate.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Enter starts a new line, so Ctrl-D is what submits.
 */

export type TextareaProps = {
  label: string
  placeholder?: string
  defaultValue?: string
  hint?: string
  required?: RequiredOption
  validate?: ((value: string) => string | undefined) | undefined
  transform?: ((value: string) => string) | undefined
  /** Visible lines. The box keeps this height whatever has been typed. */
  rows?: number
  width: number
  onSubmit: (value: string) => void
  /** Ctrl-C. Ends the run rather than handing a value back. */
  onCancel: (value: string) => void
}

/** The box's padding and right border. */
const CHROME = 2

type State = Edit & { firstVisible: number; error: string; validated: boolean }

type InputKey = EditKey & {
  upArrow: boolean
  downArrow: boolean
  return: boolean
}

/** One visual line, with the cursor drawn as an inverse block when it sits on this one. */
function Line({ text, cursor }: { text: string; cursor: number | null }) {
  if (cursor === null) {
    return <Text>{text}</Text>
  }

  const characters = graphemes(text)

  return (
    <Text>
      {characters.slice(0, cursor).join('')}
      <Text inverse>{characters[cursor] ?? ' '}</Text>
      {characters.slice(cursor + 1).join('')}
    </Text>
  )
}

export function Textarea({
  label,
  placeholder = '',
  defaultValue = '',
  hint = '',
  required = false,
  validate,
  transform,
  rows = 5,
  width,
  onSubmit,
  onCancel,
}: TextareaProps) {
  /**
   * The cursor opens at the start, not the end of the value.
   *
   * The viewport opens at the top, so a default long enough to scroll put the cursor on a row
   * nobody could see — and the first arrow key scrolled the whole box to catch up with it, which
   * reads as the field jumping the moment you touch it. Starting at the start is also what a
   * pre-filled field is for: the value is there to be read and edited, and the top is where you
   * read from.
   *
   * `text` still opens at the end, and should: a single line scrolls horizontally *with* the
   * cursor, so what you are shown and where you are typing never disagree.
   */
  const [state, setState] = useState<State>({
    value: defaultValue,
    cursor: 0,
    firstVisible: 0,
    error: '',
    validated: false,
  })

  const { value, cursor, firstVisible, error } = state

  const check = validator({ required, blank: blankText, validate, transform })

  const textWidth = (scrollable: boolean): number => width - CHROME - (scrollable ? 1 : 0)

  /** Measured against the width the text will actually be wrapped at when it does not scroll. */
  const linesFor = (candidate: string): ReturnType<typeof wrapLines> =>
    wrapLines(candidate, textWidth(false))

  /** Moves a row at a time, keeping the column where it can. */
  const move = (current: State, delta: number): Edit => {
    const lines = linesFor(current.value)
    const row = rowAt(lines, current.cursor)
    const target = row + delta

    if (target < 0) {
      return { value: current.value, cursor: 0 }
    }

    if (target >= lines.length) {
      return { value: current.value, cursor: graphemes(current.value).length }
    }

    const column = current.cursor - (lines[row]?.start ?? 0)
    const destination = lines[target]

    if (destination === undefined) {
      return current
    }

    return {
      value: current.value,
      cursor: destination.start + Math.min(column, graphemes(destination.text).length),
    }
  }

  const settle = (current: State, next: Edit): State => {
    const row = rowAt(linesFor(next.value), next.cursor)

    return {
      ...current,
      ...next,
      ...windowFor(row, current.firstVisible, rows),
      error: current.validated ? check(next.value) : current.error,
    }
  }

  const reduce = (current: State, input: string, key: InputKey): State => {
    if (ctrl(input, key, 'd')) {
      const failure = check(current.value)

      if (failure !== '') {
        return { ...current, error: failure, validated: true }
      }

      // Deferred: an updater must stay free of side effects.
      queueMicrotask(() => onSubmit(transform ? transform(current.value) : current.value))

      return current
    }

    // Enter is a newline here, which is why submitting needs a key of its own.
    if (key.return || input === '\r' || input === '\n') {
      const characters = graphemes(current.value)

      return settle(current, {
        value: `${characters.slice(0, current.cursor).join('')}\n${characters.slice(current.cursor).join('')}`,
        cursor: current.cursor + 1,
      })
    }

    if (key.upArrow || ctrl(input, key, 'p')) {
      return settle(current, move(current, -1))
    }

    if (key.downArrow || ctrl(input, key, 'n')) {
      return settle(current, move(current, 1))
    }

    const edited = edit(current, input, key)

    return edited === null ? current : settle(current, edited)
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
  const lines = linesFor(value)
  const thumb = thumbRow(lines.length, rows, firstVisible)
  const row = rowAt(lines, cursor)
  const visible = lines.slice(firstVisible, firstVisible + rows)

  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter isBox={true} symbol={failed ? glyph.warning : glyph.pending}>
        <TitledBox
          title={label}
          footer="Ctrl+D to submit"
          width={width}
          {...(failed ? { titleColor: 'yellow' } : {})}
        >
          {/* Always `rows` tall, so the box does not grow as it is typed into. */}
          {Array.from({ length: rows }, (_, index) => {
            const line = visible[index]
            const isCursorRow = firstVisible + index === row

            return (
              <Box key={`line-${firstVisible + index}`} height={1}>
                {value === '' && index === 0 ? (
                  <Text dimColor>
                    <Text inverse>{graphemes(placeholder)[0] ?? ' '}</Text>
                    {graphemes(placeholder).slice(1).join('')}
                  </Text>
                ) : (
                  <Line
                    text={line?.text ?? ''}
                    cursor={line !== undefined && isCursorRow ? cursor - line.start : null}
                  />
                )}
                <Box flexGrow={1} />
                {thumb >= 0 ? (
                  <Text color={index === thumb ? 'cyan' : RAIL_COLOR}>
                    {index === thumb ? '┃' : '│'}
                  </Text>
                ) : null}
                <Text> </Text>
              </Box>
            )
          })}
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
