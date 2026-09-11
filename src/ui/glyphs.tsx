import { Text } from 'ink'

/** The rail, its connectors and the box borders all share this, so they read as one line. */
export const RAIL_COLOR = 'gray'

/** Elements, not a character table plus a colour table — a glyph is only ever both together. */
export const glyph = {
  dot: <Text color="cyan">•</Text>,
  pending: <Text color="yellow">◆</Text>,
  success: <Text color="green">✔</Text>,
  failure: <Text color="red">✘</Text>,
  warning: <Text color="yellow">▲</Text>,
  bar: <Text color={RAIL_COLOR}>│</Text>,
  prompt: <Text color="cyan">&gt;</Text>,
}
