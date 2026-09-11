import { Box, Text, useAnimation } from 'ink'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'

const FRAMES = ['\u2802', '\u2812', '\u2810', '\u2830', '\u2820', '\u2824', '\u2804', '\u2806']
const INTERVAL = 80

/**
 * A braille spinner on a labelled line.
 *
 * Ink owns the redraw, which matters: the hand-rolled version rewound a fixed two lines, so a
 * label long enough to wrap would corrupt the output. `useAnimation` also shares one timer across
 * every animated component, so several live views cost one render cycle.
 */
export function Spinner({ label }: { label: string }) {
  const { frame } = useAnimation({ interval: INTERVAL })
  const frameGlyph = FRAMES[frame % FRAMES.length]

  // The frame goes in the gutter, where the status glyph belongs, so the spinner reads as part
  // of the timeline rather than as indented content.
  // The separating rail line lives inside the tree rather than being written before mounting,
  // so clearing the spinner takes it away too and the next block supplies its own.
  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter symbol={<Text color="cyan">{frameGlyph}</Text>}>
        <Text wrap="wrap">{label}</Text>
      </Gutter>
    </Box>
  )
}
