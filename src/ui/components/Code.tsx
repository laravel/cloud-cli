import { Text } from './Text.js'
import type { ReactNode } from 'react'

/**
 * The one piece of markup this CLI has: a backtick pair renders cyan, backticks included.
 *
 * It already means "this is a name, a path or a command" everywhere — in prose, in a callout, in
 * a success line — so the same spans are read wherever someone is shown a string they might type
 * back. `wrap.ts` treats the pair as one unbreakable token for the same reason.
 *
 * **Render this inside a `<Text>`, never a `<Box>`.** These are inline spans, and Ink stacks a
 * Box's Text children vertically — which would put every name on a line of its own.
 *
 * `color` and `dim` are applied to the text *around* the spans rather than by the caller wrapping
 * the whole thing. Chalk nests, so a cyan span inside a dim parent comes out dim cyan: styling the
 * plain parts instead is what keeps a name at full strength inside a dim box title.
 */

/** Capturing, so `split` keeps the matches. Mirrors `wrap.ts`'s atomic-token pattern. */
const CODE = /(`[^`]*`)/

export function CodeSpans({
  text,
  color,
  dim = false,
}: {
  text: string
  color?: string | undefined
  dim?: boolean | undefined
}): ReactNode {
  return text.split(CODE).map((part, index) =>
    CODE.test(part) ? (
      // A span has no identity of its own, and nothing here reorders.
      // oxlint-disable-next-line no-array-index-key
      <Text key={`code-${index}`} color="cyan">
        {part}
      </Text>
    ) : (
      // oxlint-disable-next-line no-array-index-key
      <Text key={`text-${index}`} dimColor={dim} {...(color === undefined ? {} : { color })}>
        {part}
      </Text>
    ),
  )
}
