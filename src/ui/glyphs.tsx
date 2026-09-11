import { Text } from 'ink'

/** The rail, its connectors and the box borders all share this, so they read as one line. */
export const RAIL_COLOR = 'gray'

/**
 * The status glyphs, ready to render.
 *
 * Elements rather than a character table plus a colour table: a glyph is only ever a character in
 * a colour, so keeping the two together removes a whole layer of lookup at every call site.
 */
export const glyph = {
  dot: <Text color="cyan">•</Text>,
  pending: <Text color="yellow">◆</Text>,
  success: <Text color="green">✔</Text>,
  failure: <Text color="red">✘</Text>,
  warning: <Text color="yellow">▲</Text>,
  bar: <Text color={RAIL_COLOR}>│</Text>,
}
