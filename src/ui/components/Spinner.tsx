import { Box, useAnimation } from 'ink'
import { Text } from './Text.js'
import { glyph } from '../glyphs.js'
import { CodeSpans } from './Code.js'
import { Gutter } from './Gutter.js'

export const FRAMES = [
  '\u2802',
  '\u2812',
  '\u2810',
  '\u2830',
  '\u2820',
  '\u2824',
  '\u2804',
  '\u2806',
]

export const INTERVAL = 80

/**
 * Ink owns the redraw, which matters: the hand-rolled version rewound a fixed two lines, so a
 * label long enough to wrap corrupted the output.
 */
export function Spinner({ label }: { label: string }) {
  const { frame } = useAnimation({ interval: INTERVAL })
  const frameGlyph = FRAMES[frame % FRAMES.length]

  // The rail line lives inside the tree so clearing the spinner takes it away too.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter symbol={<Text color="cyan">{frameGlyph}</Text>}>
        <Text wrap="wrap">
          <CodeSpans text={label} />
        </Text>
      </Gutter>
    </Box>
  )
}
