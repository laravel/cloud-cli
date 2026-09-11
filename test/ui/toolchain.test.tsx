import { Box, renderToString, Text } from 'ink'
import { describe, expect, it } from 'vite-plus/test'

/**
 * Guards the one Ink behaviour the architecture rests on: static output is rendered with
 * `renderToString`, so one-shot commands and live views share components. If that breaks, it is
 * an architectural problem rather than a component bug.
 *
 * Retire this file once real components have tests — they cover the JSX pipeline and yoga
 * implicitly, and this assertion becomes redundant.
 */
describe('Ink toolchain', () => {
  it('renders to a string without a terminal, box drawing intact', () => {
    const output = renderToString(
      <Box flexDirection="column">
        <Text>probe</Text>
        <Text dimColor>│ nested</Text>
      </Box>,
      { columns: 40 },
    )

    expect(output).toBe('probe\n│ nested')
  })
})
