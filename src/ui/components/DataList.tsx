import { Box, Text } from 'ink'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'

/**
 * Label/value pairs down the timeline.
 *
 * A value may be a string, a list of strings, or `[value, suffix]` pairs — the suffix renders dim
 * after the value, which is how ids trail their names. Wrapping is Ink's (`<Text wrap="wrap">`),
 * so long values break correctly for wide characters without any measuring here.
 */

export type DataListValue =
  | string
  | null
  | readonly string[]
  | readonly (readonly [string, string?])[]

export type DataListEntry = readonly [label: string, value: DataListValue]

const EM_DASH = '—'

const isPairList = (value: DataListValue): value is readonly (readonly [string, string?])[] =>
  Array.isArray(value) && Array.isArray(value[0])

function Value({ value }: { value: DataListValue }) {
  // Dim, not green: green is the colour of a value and this is the absence of one.
  if (value === null || (typeof value === 'string' && value.trim() === '')) {
    return <Text dimColor>{EM_DASH}</Text>
  }

  if (typeof value === 'string') {
    return (
      <Text color="green" wrap="wrap">
        {value}
      </Text>
    )
  }

  if (isPairList(value)) {
    if (value.length === 0) {
      return <Text dimColor>{EM_DASH}</Text>
    }

    return (
      <>
        {value.map(([main, suffix]) => (
          <Text key={`${main}-${suffix ?? ''}`} color="green" wrap="wrap">
            {main}
            {suffix ? <Text dimColor> {suffix}</Text> : null}
          </Text>
        ))}
      </>
    )
  }

  const lines = value as readonly string[]

  if (lines.length === 0) {
    return <Text dimColor>{EM_DASH}</Text>
  }

  return (
    <>
      {lines.map((line) => (
        <Text key={line} color="green" wrap="wrap">
          {line}
        </Text>
      ))}
    </>
  )
}

export function DataList({ entries }: { entries: readonly DataListEntry[] }) {
  return (
    <Gutter symbol={glyph.dot}>
      <Box flexDirection="column">
        {entries.map(([label, value], index) => (
          <Box
            key={label}
            flexDirection="column"
            marginBottom={index === entries.length - 1 ? 0 : 1}
          >
            <Text dimColor>{label}</Text>
            <Value value={value} />
          </Box>
        ))}
      </Box>
    </Gutter>
  )
}
