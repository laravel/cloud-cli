import { Box, Text, useAnimation } from 'ink'
import { useEffect, useMemo } from 'react'
import stringWidth from 'string-width'
import type { Font } from '../font.js'
import { loadFont } from '../font.js'
import { Gutter } from './Gutter.js'

/**
 * The message's letters rise into place one after another.
 *
 * Prompts drives this with an `Animatable` per letter — a little state machine with delays,
 * limits and pauses — and then rewinds the cursor by hand each frame. Here a letter's progress
 * is a pure function of the frame number, so the whole class and the cursor arithmetic go.
 */

const INTERVAL = 25

/**
 * `*` toggles emphasis, the way Prompts marks the loud part of the message.
 *
 * Prompts colours these with Symfony's `comment` and `info` — yellow and green — which mean
 * warning and resolved value everywhere else here. The loud letters take cyan, which is what an
 * intro is; the quiet ones stay the terminal's own foreground. Gray was tried and six rows of
 * solid block at `90` has nothing like enough contrast to read.
 */
function parse(message: string, font: Font) {
  const letters: (readonly string[])[] = []
  const emphasised: boolean[] = []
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
    emphasised.push(loud)
  }

  return { letters, emphasised }
}

/** Hung off the rail like every other block, so the announcement opens the timeline. */
function Art({
  letters,
  emphasised,
  height,
  revealed,
}: {
  letters: readonly (readonly string[])[]
  emphasised: readonly boolean[]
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

            if (emphasised[index] === true) {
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

export function SlideInFrame({ message }: { message: string }) {
  const font = loadFont()
  const { letters, emphasised } = parse(message, font)

  return (
    <Art
      letters={letters}
      emphasised={emphasised}
      height={font.height}
      revealed={() => font.height}
    />
  )
}

export function SlideIn({ message, onDone }: { message: string; onDone: () => void }) {
  const { frame } = useAnimation({ interval: INTERVAL })
  const font = useMemo(() => loadFont(), [])
  const { letters, emphasised } = useMemo(() => parse(message, font), [message, font])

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
      emphasised={emphasised}
      height={font.height}
      revealed={(index) => Math.max(0, Math.min(font.height, frame - index))}
    />
  )
}
