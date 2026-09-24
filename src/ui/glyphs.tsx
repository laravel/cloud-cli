import { Text } from './components/Text.js'

/** The rail, its connectors and the box borders all share this, so they read as one line. */
export const RAIL_COLOR = 'gray'

/** Elements, not a character table plus a color table — a glyph is only ever both together. */
export const glyph = {
  dot: <Text color="cyan">•</Text>,
  /**
   * A prompt waiting on an answer. Shape carries the state, not color: yellow already means a
   * validation error and a warning, and a question nobody has answered yet is neither. Cyan is
   * what active means, so only the glyph changes — `•` is a note, `◆` is a question, `✔` the
   * answer.
   */
  pending: <Text color="cyan">◆</Text>,
  success: <Text color="green">✔</Text>,
  failure: <Text color="red">✘</Text>,
  warning: <Text color="yellow">▲</Text>,
  /** Something that never happened — a step canceled or skipped — present so the sequence is whole. */
  idle: <Text dimColor>•</Text>,
  bar: <Text color={RAIL_COLOR}>│</Text>,
  prompt: <Text color="cyan">&gt;</Text>,
}
