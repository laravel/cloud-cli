import { Box, Transform } from 'ink'
import { Text } from './Text.js'
import { printable } from '../printable.js'
import type { ReactNode } from 'react'
import stringWidth from 'string-width'
import supportsHyperlinks from 'supports-hyperlinks'
import type { CalloutContent, CalloutElement } from '../elements.js'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'
import { Prose } from './Prose.js'
import { longestToken } from '../wrap.js'
import { contentWidth, TitledBox } from './TitledBox.js'

/**
 * A titled block of prose, lists and links — the long-form sibling of `Note`, which is one line.
 *
 * Layout is Yoga's: a marker column beside a growing text column gives each list item its hanging
 * indent, and it stays right when the terminal resizes.
 *
 * No `⚠` in the title. Status lives in the rail glyph — that is how `Note` reads — and the border
 * stays `RAIL_COLOR` because it is the timeline's, not the block's. The title carries the color
 * instead, which is what `TitledBox.titleColor` exists for.
 */

/**
 * No `⚠` in the title. Status is the rail glyph, the way `Note` does it, and the border stays
 * `RAIL_COLOR` — it belongs to the timeline, not to the block. The title carries the color
 * instead, which is what `TitledBox.titleColor` is for.
 */
export type CalloutType = 'info' | 'success' | 'warning' | 'error'

const BULLET = '· '
const BULLET_WIDTH = stringWidth(BULLET)

/** The same four the glyph table gives `note`, so a box and a line mean the same thing. */
const TYPES = {
  info: { symbol: glyph.dot, color: 'cyan' },
  success: { symbol: glyph.success, color: 'green' },
  warning: { symbol: glyph.warning, color: 'yellow' },
  error: { symbol: glyph.failure, color: 'red' },
} as const

/**
 * A marker in a fixed column and the text beside it, so a wrapped line lands under the text and
 * not under the marker.
 *
 * No `flexBasis={0}` here, unlike `TitledBox`'s rule: a zero basis makes Yoga size the text
 * column from nothing and every line comes out one character wide. The text shrinks to fit
 * because the box it sits in already has a width.
 */
function Item({ marker, children }: { marker: string; children: ReactNode }) {
  return (
    <Box>
      <Box flexShrink={0} width={stringWidth(marker)}>
        <Text dimColor>{marker}</Text>
      </Box>
      <Box flexGrow={1}>{children}</Box>
    </Box>
  )
}

function List({
  items,
  spaced,
  marker,
  width,
}: {
  items: readonly string[]
  spaced: boolean
  marker: (index: number) => string
  width: number
}) {
  return (
    <Box flexDirection="column">
      {items.map((item, index) => (
        <Box key={`item-${index}`} marginBottom={spaced && index < items.length - 1 ? 1 : 0}>
          <Item marker={marker(index)}>
            <Prose text={item} width={width - stringWidth(marker(index))} />
          </Item>
        </Box>
      ))}
    </Box>
  )
}

function Element({ element, width }: { element: CalloutElement; width: number }) {
  if (element.kind === 'heading') {
    return (
      <Text bold wrap="wrap">
        {element.text}
      </Text>
    )
  }

  if (element.kind === 'bulleted') {
    return <List items={element.items} spaced={element.spaced} marker={() => '· '} width={width} />
  }

  if (element.kind === 'numbered') {
    const markerWidth = stringWidth(`${element.items.length}.`)

    return (
      <List
        items={element.items}
        spaced={element.spaced}
        marker={(index) => `${`${index + 1}.`.padStart(markerWidth)} `}
        width={width}
      />
    )
  }

  if (element.kind === 'keyValue') {
    const widest = Math.max(0, ...element.items.map(([key]) => stringWidth(key)))

    return (
      <Box flexDirection="column">
        {element.items.map(([key, value]) => (
          <Item key={key} marker={`${key.padEnd(widest)}  `}>
            <Prose text={value} width={width - widest - 2} />
          </Item>
        ))}
      </Box>
    )
  }

  return <Link url={element.url} label={element.label} width={width} />
}

/**
 * OSC 8, applied through `<Transform>` so it never reaches the layout.
 *
 * This is the whole trick, and doing it in the text was the mistake: Ink's wrapper counts escape
 * bytes as visible characters, so a link written into the string overruns its box. `<Transform>`
 * runs after Yoga has measured and wrapped, once per line — which also means a label that wraps
 * becomes one link per line rather than a broken one.
 *
 * `ink-link` puts its unsupported-terminal fallback inside the transform, which appends the URL
 * after layout and overflows for exactly the original reason. So the choice is made out here
 * instead, where the extra text is still measured.
 */
function Link({
  url,
  label,
  width,
}: {
  url: string
  label?: string | undefined
  width?: number | undefined
}) {
  // Underlined as well as cyan. A bare URL announces itself; a label like `Deployment history`
  // does not, and a terminal that hangs a hyperlink off it gives no hint of its own — so the text
  // has to say it is one.
  if (!supportsHyperlinks.stdout) {
    // `label url` on one line only while it fits. Ink wraps at `hard: true`, so the alternative is
    // the URL cut wherever the label happens to end — and half a URL cannot be copied. Given the
    // whole line to itself it breaks only if it is genuinely longer than the box, which is the
    // `breakLongWords: false` behavior every other wrapper here already has.
    const together = label === undefined ? url : `${label} ${url}`
    const fits = width === undefined || stringWidth(together) <= width

    if (label !== undefined && !fits) {
      return (
        <Box flexDirection="column">
          <Text color="cyan" underline wrap="wrap">
            {label}
          </Text>
          <Text color="cyan" dimColor wrap="wrap">
            {url}
          </Text>
        </Box>
      )
    }

    return (
      <Text color="cyan" wrap="wrap">
        {label === undefined ? null : (
          <>
            <Text underline>{label}</Text>{' '}
          </>
        )}
        <Text dimColor={label !== undefined} underline={label === undefined}>
          {url}
        </Text>
      </Text>
    )
  }

  return (
    // An ESC or BEL in the URL would end the sequence early and print the rest as text.
    <Transform transform={(line) => `\u001B]8;;${printable(url)}\u001B\\${line}\u001B]8;;\u001B\\`}>
      <Text color="cyan" underline wrap="wrap">
        {label ?? url}
      </Text>
    </Transform>
  )
}

/**
 * The content width this callout needs if nothing in it is to be cut — the widest unbreakable
 * token, plus whatever marker sits in front of it.
 *
 * `output.tsx` compares it against the shared box width and grows the box when the terminal has
 * room. A list marker and a key column are part of the requirement because they are part of the
 * line the text has to fit on.
 */
export function calloutMeasure(content: readonly CalloutContent[]): number {
  const needed = content.map((part) => {
    if (typeof part === 'string') {
      return longestToken(part)
    }

    if (part.kind === 'heading') {
      return longestToken(part.text)
    }

    if (part.kind === 'bulleted') {
      return Math.max(0, ...part.items.map((item) => longestToken(item) + BULLET_WIDTH))
    }

    if (part.kind === 'numbered') {
      const marker = stringWidth(`${part.items.length}.`) + 1

      return Math.max(0, ...part.items.map((item) => longestToken(item) + marker))
    }

    if (part.kind === 'keyValue') {
      const keys = Math.max(0, ...part.items.map(([key]) => stringWidth(key))) + 2

      return Math.max(0, ...part.items.map(([, value]) => longestToken(value) + keys))
    }

    // The URL gets a line of its own when the label will not fit beside it, so the URL alone is
    // what has to be accommodated.
    return stringWidth(part.url)
  })

  return Math.max(0, ...needed)
}

const Part = ({ part, width }: { part: CalloutContent; width: number }) =>
  typeof part === 'string' ? (
    <Prose text={part} width={width} />
  ) : (
    <Element element={part} width={width} />
  )

export function Callout({
  label,
  content,
  type = 'info',
  info,
  width,
}: {
  label: string
  content: readonly CalloutContent[]
  type?: CalloutType | undefined
  info?: string | undefined
  width: number
}) {
  const { symbol, color } = TYPES[type]

  return (
    <Gutter symbol={symbol} isBox={true}>
      <TitledBox title={label} titleColor={color} footer={info} width={width}>
        {content.map((part, index) => (
          <Box
            key={`part-${index}`}
            flexDirection="column"
            marginBottom={index === content.length - 1 ? 0 : 1}
          >
            <Part part={part} width={contentWidth(width)} />
          </Box>
        ))}
      </TitledBox>
    </Gutter>
  )
}
