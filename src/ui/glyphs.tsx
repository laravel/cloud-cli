import { Text } from 'ink'

/** The rail, its connectors and the box borders all share this, so they read as one line. */
export const RAIL_COLOR = 'gray'

/** Elements, not a character table plus a colour table — a glyph is only ever both together. */
export const glyph = {
  dot: <Text color="cyan">•</Text>,
  /**
   * A prompt waiting on an answer. Shape rather than colour carries it: the PHP draws this yellow,
   * but yellow here means a validation error and a warning, and a question nobody has answered yet
   * is neither. Cyan is already what active means, so only the glyph changes — `•` is a note, `◆`
   * is a question, `✔` is the answer.
   */
  pending: <Text color="cyan">◆</Text>,
  success: <Text color="green">✔</Text>,
  failure: <Text color="red">✘</Text>,
  warning: <Text color="yellow">▲</Text>,
  bar: <Text color={RAIL_COLOR}>│</Text>,
  prompt: <Text color="cyan">&gt;</Text>,
}
