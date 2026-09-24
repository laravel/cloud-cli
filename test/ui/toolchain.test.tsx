// oxlint-disable-next-line no-restricted-imports -- this test is about Ink itself
import { Box, renderToString, Text } from 'ink'
import { describe, expect, it } from 'vite-plus/test'

/** Retire once real components have tests; they cover the JSX pipeline and yoga implicitly. */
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
