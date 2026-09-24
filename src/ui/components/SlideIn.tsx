import { Box, useAnimation } from 'ink'
import { Text } from './Text.js'
import { useEffect, useMemo } from 'react'
import stringWidth from 'string-width'
import type { Font } from '../font.js'
import { Gutter } from './Gutter.js'

/**
 * The message's letters rise into place one after another.
 *
 * A letter's progress is a pure function of the frame number, so there is no per-letter state
 * machine and no cursor arithmetic — Ink redraws and the frame counter says where everything is.
 */

const INTERVAL = 35

/**
 * `*` toggles emphasis: it marks the loud part of the message.
 *
 * The loud letters take cyan, which is what an intro is; the quiet ones stay the terminal's own
 * foreground. Yellow and green were the obvious pair and are wrong — they mean warning and
 * resolved value everywhere else. Gray was tried too: six rows of solid block at `90` has nothing
 * like enough contrast to read.
 */
function parse(message: string, font: Font) {
  const letters: (readonly string[])[] = []
  const emphasized: boolean[] = []
  let loud = false

  for (const character of message.toUpperCase()) {
    if (character === '*') {
      loud = !loud
      continue
    }

    const glyph = font.glyphs.get(character)

    if (glyph === undefined) {
      continue
    }

    letters.push(glyph)
    emphasized.push(loud)
  }

  return { letters, emphasized }
}

/** Hung off the rail like every other block, so the announcement opens the timeline. */
function Art({
  letters,
  emphasized,
  height,
  revealed,
}: {
  letters: readonly (readonly string[])[]
  emphasized: readonly boolean[]
  height: number
  /** How many of a letter's rows have arrived, counted from its top. */
  revealed: (index: number) => number
}) {
  return (
    <Gutter>
      {Array.from({ length: height }, (_, row) => (
        <Box key={`row-${row}`}>
          {letters.map((glyph, index) => {
            const shown = revealed(index)
            const from = height - shown

            const text =
              row < from ? ' '.repeat(stringWidth(glyph[0] ?? '')) : (glyph[row - from] ?? '')

            if (emphasized[index] === true) {
              return (
                <Text key={`letter-${index}`} color="cyan">
                  {text}
                </Text>
              )
            }

            return <Text key={`letter-${index}`}>{text}</Text>
          })}
        </Box>
      ))}
    </Gutter>
  )
}

export function SlideInFrame({ message, font }: { message: string; font: Font }) {
  const { letters, emphasized } = parse(message, font)

  return (
    <Art
      letters={letters}
      emphasized={emphasized}
      height={font.height}
      revealed={() => font.height}
    />
  )
}

export function SlideIn({
  message,
  font,
  onDone,
}: {
  message: string
  font: Font
  onDone: () => void
}) {
  const { frame } = useAnimation({ interval: INTERVAL })
  const { letters, emphasized } = useMemo(() => parse(message, font), [message, font])

  // Each letter starts one frame after the one before it, so they arrive in order.
  const done = frame >= font.height + letters.length

  useEffect(() => {
    if (done) {
      onDone()
    }
  }, [done, onDone])

  return (
    <Art
      letters={letters}
      emphasized={emphasized}
      height={font.height}
      revealed={(index) => Math.max(0, Math.min(font.height, frame - index))}
    />
  )
}
