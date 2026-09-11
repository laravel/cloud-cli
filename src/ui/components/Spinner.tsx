import { Text, useAnimation } from 'ink'
import { SPINNER_FRAMES, SPINNER_INTERVAL } from '../theme.js'
import { Gutter } from './Gutter.js'

/**
 * A braille spinner on a labelled line.
 *
 * Ink owns the redraw, which matters: the hand-rolled version rewound a fixed two lines, so a
 * label long enough to wrap would corrupt the output. `useAnimation` also shares one timer across
 * every animated component, so several live views cost one render cycle.
 */
export function Spinner({ label }: { label: string }) {
  const { frame } = useAnimation({ interval: SPINNER_INTERVAL })
  const glyph = SPINNER_FRAMES[frame % SPINNER_FRAMES.length]

  // The frame goes in the gutter, where the status glyph belongs, so the spinner reads as part
  // of the timeline rather than as indented content.
  return (
    <Gutter symbol={<Text color="cyan">{glyph}</Text>}>
      <Text wrap="wrap">{label}</Text>
    </Gutter>
  )
}
