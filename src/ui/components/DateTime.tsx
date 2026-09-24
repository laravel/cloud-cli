import { Box, useInput } from 'ink'
import { Text } from './Text.js'
import { useState } from 'react'
import { glyph } from '../glyphs.js'
import { isCancel, isEnter, keystrokes } from '../keys.js'
import type { Moment, Segment } from '../moment.js'
import {
  SEGMENTS,
  WIDTHS,
  clamp,
  floorToMinute,
  movable,
  pieces,
  relative,
  step,
  toDate,
  toMoment,
  withSegment,
} from '../moment.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * A moment in time, edited a field at a time.
 *
 * Not a calendar grid: browsing months is the wrong shape for what this is asked for. The one
 * place a timestamp is wanted — restoring a database to just before something broke — the answer
 * is always near now and always inside a window, so the useful thing is a bounded field you nudge,
 * with the distance from now spelled out underneath.
 *
 * Left and right move between the fields, up and down change the one under the cursor, and digits
 * type into it. Every change is clamped into the window, so an invalid moment cannot be submitted
 * — there is nothing to validate and no error state to render.
 */

export type DateTimeProps = {
  label: string
  /** Defaults to `latest`, which is the answer most of the way there for a restore. */
  defaultValue?: Date | undefined
  earliest: Date
  latest: Date
  /** Defaults to naming the directions and the window; see `guidance`. */
  hint?: string | undefined
  width: number
  onSubmit: (value: Date) => void
  onCancel: (label: string) => void
}

type State = { moment: Moment; at: number; typed: string }

export function DateTime({
  label,
  defaultValue,
  earliest: rawEarliest,
  latest: rawLatest,
  hint,
  width,
  onSubmit,
  onCancel,
}: DateTimeProps) {
  // Floored once, here, so every comparison downstream is minute against minute.
  const earliest = floorToMinute(rawEarliest)
  const latest = floorToMinute(rawLatest)

  const start = clamp(toMoment(defaultValue ?? latest), earliest, latest)

  /** The fields this window can actually move through; see `movable`. */
  const open = (moment: Moment): number[] =>
    SEGMENTS.map((_, index) => index).filter((index) =>
      movable(moment, SEGMENTS[index] as Segment, earliest, latest),
    )

  /** The coarsest field that moves — the day on a week of history, the hour on a day of it. */
  const first = (moment: Moment): number => open(moment)[0] ?? SEGMENTS.length - 1

  const [state, setState] = useState<State>({ moment: start, at: first(start), typed: '' })

  const segment = SEGMENTS[state.at] as Segment

  /** Skips the fields that cannot move, so `←→` never parks the cursor somewhere inert. */
  const move = (current: State, delta: number): number => {
    const reachable = open(current.moment)
    const beyond = reachable.filter((index) =>
      delta > 0 ? index > current.at : index < current.at,
    )

    return (delta > 0 ? beyond[0] : beyond.at(-1)) ?? current.at
  }

  const reduce = (current: State, input: string, key: Record<string, boolean>): State => {
    if (key.leftArrow) {
      return { ...current, at: move(current, -1), typed: '' }
    }

    if (key.rightArrow) {
      return { ...current, at: move(current, 1), typed: '' }
    }

    const here = SEGMENTS[current.at] as Segment

    if (key.upArrow || key.downArrow) {
      const moment = step(current.moment, here, key.upArrow ? 1 : -1)

      return { ...current, moment: clamp(moment, earliest, latest), typed: '' }
    }

    if (!/^[0-9]$/.test(input)) {
      return current
    }

    // Digits fill the field left to right and move on once it is full, so a whole timestamp can
    // be typed straight through without touching the arrows.
    const typed = (current.typed + input).slice(-WIDTHS[here])
    const value = Number.parseInt(typed, 10)
    const moment = clamp(withSegment(current.moment, here, value), earliest, latest)
    const full = typed.length === WIDTHS[here]

    return {
      moment,
      at: full ? move({ ...current, moment }, 1) : current.at,
      typed: full ? '' : typed,
    }
  }

  useInput((input, key) => {
    if (isCancel(input, key)) {
      onCancel(label)

      return
    }

    if (isEnter(input, key)) {
      // `toDate`, not the `Date` constructor: the constructor reads its arguments as local time
      // and the moment is UTC, so building it here shifted the answer by the machine's offset.
      onSubmit(toDate(state.moment))

      return
    }

    for (const stroke of keystrokes(input, key)) {
      setState((current) => reduce(current, stroke, key as unknown as Record<string, boolean>))
    }
  })

  const now = new Date()

  /**
   * Which way is backwards, and how far back it goes.
   *
   * Both are invisible otherwise. The prompt opens on `latest`, so `↑` does nothing at all from
   * the starting position — and anyone who reads `↑` as "earlier", the way it works in a list,
   * finds a control that appears broken. The window has no other tell either: the footer says how
   * long ago the *current* value is, never where the bottom is.
   */
  const guidance =
    hint ?? `↓ earlier · ↑ later · ←→ move · back to ${relative(toMoment(earliest), latest)}`

  return (
    <>
      <Gutter isBox={true} symbol={glyph.pending}>
        <TitledBox title={label} footer={relative(state.moment, now)} width={width}>
          <Box>
            <Text>
              {pieces(state.moment).map((piece) => {
                const fixed = !movable(state.moment, piece.segment, earliest, latest)

                return (
                  <Text key={piece.segment}>
                    <Text inverse={piece.segment === segment} dimColor={fixed}>
                      {piece.text}
                    </Text>
                    {/* The separators follow the field before them; ` UTC` is always dim, since
                        it is a label rather than something the cursor can reach. */}
                    <Text dimColor={fixed || piece.after === ' UTC'}>{piece.after}</Text>
                  </Text>
                )
              })}
            </Text>
          </Box>
        </TitledBox>
      </Gutter>
      <Gutter>
        <Text dimColor>{guidance}</Text>
      </Gutter>
    </>
  )
}
