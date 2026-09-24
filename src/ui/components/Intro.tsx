import { Text } from './Text.js'
import { Gutter } from './Gutter.js'

/**
 * The line that opens a command.
 *
 * Not a `Note`: those are a status glyph in the rail with a message beside it, and this is a
 * header. Drawn as a filled block the width of its own title.
 *
 * `▐` in place of the rail glyph — a right half block, so it fills from the cell's midpoint,
 * which is exactly where `│` draws its line. The rail therefore continues into the block
 * rather than stopping at it, and the fill that follows is flush against it with no seam. `▌`
 * fills the other half and would leave a gap.
 *
 * Two spaces before the title, so it sits in the same column as every other label on the timeline.
 * `Gutter` takes `flush` for that: a one-column gutter with no connector.
 *
 * The fill is how it looks today, not what it is. A new treatment goes here.
 */

const HALF_BLOCK = <Text color="cyan">{'▐'}</Text>

export function Intro({ message }: { message: string }) {
  return (
    <Gutter symbol={HALF_BLOCK} flush={true}>
      <Text bold backgroundColor="cyan" color="black">
        {`  ${message} `}
      </Text>
    </Gutter>
  )
}
