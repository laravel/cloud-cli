import { Box, Text } from 'ink'
import { wrapProse } from '../wrap.js'

/**
 * Text broken for reading: wrapped on tokens rather than characters, with backticks cyan.
 *
 * Every line is emitted already short enough, so Ink's own wrapping never runs — which is the
 * point, since Ink's would cut through a URL.
 *
 * **A column of `<Text>`, never a `<Text>` of `<Text>`.** Nested Text is inline: Ink concatenates
 * the children into one string, so pre-wrapped lines come back joined, and joined without the
 * spaces the breaks consumed. That is why the colour sits on each line rather than on a wrapper
 * around them.
 */

/** A backtick pair renders cyan, backticks included. */
const CODE = /(`[^`]*`)/

/**
 * `width` is the measure to break at. Without one the text is handed to Ink whole and wrapped to
 * whatever box it is in — which is what a callout wants, since its content already sits inside a
 * fixed-width frame and working the inner width back out here would mean replicating `Gutter` and
 * `TitledBox`'s arithmetic in a third place. Only the backtick colouring is shared then.
 */
export function Prose({
  text,
  width,
  color,
}: {
  text: string
  width?: number | undefined
  color?: string | undefined
}) {
  const lines = width === undefined ? [text] : wrapProse(text, width)

  return (
    <Box flexDirection="column">
      {lines.map((line, index) => (
        <Text
          // A line has no identity of its own, and this is static output: nothing re-renders, so
          // nothing can be reordered underneath it.
          // oxlint-disable-next-line no-array-index-key
          key={`line-${index}`}
          wrap="wrap"
          {...(color === undefined ? {} : { color })}
        >
          {line.split(CODE).map((part, part_index) =>
            CODE.test(part) ? (
              // oxlint-disable-next-line no-array-index-key
              <Text key={`part-${part_index}`} color="cyan">
                {part}
              </Text>
            ) : (
              part
            ),
          )}
        </Text>
      ))}
    </Box>
  )
}
