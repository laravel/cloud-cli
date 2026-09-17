/** oclif's placeholder for whatever the binary ends up called. */
const BIN = '<%= config.bin %>'

/**
 * Example lines with the binary in front of them.
 */
export const cli = (...lines: readonly string[]): string[] =>
  lines.map((line) => (line.includes(BIN) ? line : `${BIN} ${line}`))
