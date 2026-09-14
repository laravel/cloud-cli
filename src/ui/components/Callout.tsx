import { Box, Text, Transform } from 'ink'
import type { ReactNode } from 'react'
import stringWidth from 'string-width'
import supportsHyperlinks from 'supports-hyperlinks'
import type { CalloutContent, CalloutElement } from '../elements.js'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * A titled block of prose, lists and links — the long-form sibling of `Note`, which is one line.
 *
 * Port of Prompts' `CalloutRenderer`, with its layout handed to Yoga. The PHP wraps every line by
 * hand and pads the continuations to line up under the first, which is what `ansiWordwrap` and
 * the `str_repeat(' ', …)` in each list renderer are doing; here a marker column beside a growing
 * text column gives the same hanging indent and stays right when the terminal resizes.
 *
 * Its `⚠` in the title is dropped. Status lives in the rail glyph in this design — that is how
 * `Note` reads — and the border stays `RAIL_COLOR` because it is the timeline's, not the block's.
 * The title carries the colour instead, which is what `TitledBox.titleColor` exists for.
 */

export type CalloutType = 'info' | 'warning' | 'error'

const TYPES = {
  info: { symbol: glyph.dot, color: 'cyan' },
  warning: { symbol: glyph.warning, color: 'yellow' },
  error: { symbol: glyph.failure, color: 'red' },
} as const

/** A backtick pair renders cyan, backticks included, as the PHP's `autoFormat` does. */
const CODE = /(`[^`]+`)/

function Formatted({ text }: { text: string }) {
  return (
    <Text wrap="wrap">
      {text.split(CODE).map((part, index) =>
        CODE.test(part) ? (
          <Text key={`part-${index}`} color="cyan">
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  )
}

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
}: {
  items: readonly string[]
  spaced: boolean
  marker: (index: number) => string
}) {
  return (
    <Box flexDirection="column">
      {items.map((item, index) => (
        <Box key={`item-${index}`} marginBottom={spaced && index < items.length - 1 ? 1 : 0}>
          <Item marker={marker(index)}>
            <Formatted text={item} />
          </Item>
        </Box>
      ))}
    </Box>
  )
}

function Element({ element }: { element: CalloutElement }) {
  if (element.kind === 'heading') {
    return (
      <Text bold wrap="wrap">
        {element.text}
      </Text>
    )
  }

  if (element.kind === 'bulleted') {
    return <List items={element.items} spaced={element.spaced} marker={() => '· '} />
  }

  if (element.kind === 'numbered') {
    const width = stringWidth(`${element.items.length}.`)

    return (
      <List
        items={element.items}
        spaced={element.spaced}
        marker={(index) => `${`${index + 1}.`.padStart(width)} `}
      />
    )
  }

  if (element.kind === 'keyValue') {
    const widest = Math.max(0, ...element.items.map(([key]) => stringWidth(key)))

    return (
      <Box flexDirection="column">
        {element.items.map(([key, value]) => (
          <Item key={key} marker={`${key.padEnd(widest)}  `}>
            <Formatted text={value} />
          </Item>
        ))}
      </Box>
    )
  }

  return <Link url={element.url} label={element.label} />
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
function Link({ url, label }: { url: string; label: string | undefined }) {
  if (!supportsHyperlinks.stdout) {
    return (
      <Text color="cyan" wrap="wrap">
        {label === undefined ? null : `${label} `}
        <Text dimColor={label !== undefined}>{url}</Text>
      </Text>
    )
  }

  return (
    <Transform transform={(line) => `\u001B]8;;${url}\u001B\\${line}\u001B]8;;\u001B\\`}>
      <Text color="cyan" wrap="wrap">
        {label ?? url}
      </Text>
    </Transform>
  )
}

const Part = ({ part }: { part: CalloutContent }) =>
  typeof part === 'string' ? <Formatted text={part} /> : <Element element={part} />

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
            <Part part={part} />
          </Box>
        ))}
      </TitledBox>
    </Gutter>
  )
}
