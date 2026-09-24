import { Box } from 'ink'
import { Text } from './Text.js'
import { glyph } from '../glyphs.js'
import { Gutter } from './Gutter.js'

/**
 * Label/value pairs down the timeline.
 *
 * A value may be a string, a list of strings, or `[value, suffix]` pairs — the suffix renders dim
 * after the value, which is how ids trail their names.
 *
 * Wrapping is Ink's (`<Text wrap="wrap">`), which is right here and not in a note: a value is
 * often machine text — command output, a connection string, a stack trace — where the spacing is
 * part of what is being shown. `wrapProse` rejoins tokens with single spaces, so it would
 * silently reflow a migration listing into a paragraph. What this does need is a **width**: left
 * to the gutter's `flexGrow` the value runs to the terminal's last cell, and the line below then
 * carries the remainder indented back under the rail, reading as a new value.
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
  // Dim, not green: green is the color of a value and this is the absence of one.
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

export function DataList({ entries, width }: { entries: readonly DataListEntry[]; width: number }) {
  return (
    <Gutter symbol={glyph.dot}>
      <Box flexDirection="column" width={width}>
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
