import ansis from 'ansis'
import { renderToString, Text } from 'ink'
import { describe, expect, it } from 'vite-plus/test'
import { DataList } from '../../src/ui/components/DataList.js'
import { Gutter } from '../../src/ui/components/Gutter.js'
import { Note } from '../../src/ui/components/Note.js'
import { TitledBox } from '../../src/ui/components/TitledBox.js'
import { glyph } from '../../src/ui/glyphs.js'

const lines = (node: React.ReactNode, columns = 100): string[] =>
  ansis.strip(renderToString(node, { columns })).split('\n')

/**
 * These assert the design's intent rather than a character-for-character match with the PHP CLI.
 * Human output diverges deliberately now: the rail is a border, boxes are sized by Yoga, and the
 * glyph sits inside the rail instead of substituting into its first character.
 */
describe('Gutter', () => {
  it('draws a continuous rail sized to its content', () => {
    const output = lines(
      <Gutter symbol={glyph.success}>
        <Text>one</Text>
        <Text>two</Text>
        <Text>three</Text>
      </Gutter>,
    )

    expect(output).toEqual(['│ ✔ one', '│   two', '│   three'])
  })

  it('grows the rail when content wraps, which the hand-rolled version could not', () => {
    const output = lines(
      <Gutter symbol={glyph.dot}>
        <Text wrap="wrap">{'word '.repeat(12).trim()}</Text>
      </Gutter>,
      24,
    )

    expect(output.length).toBeGreaterThan(1)
    // Every line carries the rail, including the ones wrapping created.
    expect(output.every((line) => line.startsWith('│'))).toBe(true)
    expect(output[0]?.startsWith('│ •')).toBe(true)
    expect(output[1]?.startsWith('│  ')).toBe(true)
  })

  it('reserves the glyph column when no symbol is given', () => {
    expect(lines(<Gutter>{<Text>x</Text>}</Gutter>)).toEqual(['│   x'])
  })
})

describe('TitledBox', () => {
  it('renders a rounded box with the label and info inside', () => {
    const output = lines(
      <TitledBox title="Application" footer="app-123" width={64}>
        <Text>drumkit</Text>
      </TitledBox>,
    )

    expect(output[0]?.startsWith('╭')).toBe(true)
    expect(output.at(-1)?.startsWith('╰')).toBe(true)
    expect(output[1]).toContain('Application')
    expect(output[2]).toContain('drumkit')
    expect(output[3]).toContain('app-123')
  })

  it('holds a minimum width so boxes share a rhythm across commands', () => {
    const short = lines(
      <TitledBox width={60}>
        <Text>x</Text>
      </TitledBox>,
    )
    // minWidth covers the border box, so 60 total rather than 60 of content.
    expect(short[0]).toHaveLength(60)
  })

  it('grows past the minimum for longer content', () => {
    const long = lines(
      <TitledBox width={60}>
        <Text>{'x'.repeat(80)}</Text>
      </TitledBox>,
    )

    expect(long[0]?.length).toBeGreaterThan(60)
  })
})

describe('DataList', () => {
  it('separates entries with a blank rail line', () => {
    const output = lines(
      <DataList
        entries={[
          ['ID', 'app-123'],
          ['Name', 'drumkit'],
        ]}
      />,
    )

    expect(output).toEqual(['│ • ID', '│   app-123', '│', '│   Name', '│   drumkit'])
  })

  it('renders a value/suffix pair with the suffix trailing', () => {
    const output = lines(<DataList entries={[['Environments', [['main', 'env-123']]]]} />)

    expect(output[1]).toBe('│   main env-123')
  })

  it('renders an em dash for null, blank and empty values', () => {
    expect(lines(<DataList entries={[['Slack', null]]} />)[1]).toBe('│   —')
    expect(lines(<DataList entries={[['Slack', '  ']]} />)[1]).toBe('│   —')
    expect(lines(<DataList entries={[['Envs', []]]} />)[1]).toBe('│   —')
  })

  it('wraps long values under the rail', () => {
    const output = lines(<DataList entries={[['Build', 'alpha beta gamma delta']]} />, 22)

    expect(output.length).toBeGreaterThan(2)
    expect(output.every((line) => line.startsWith('│'))).toBe(true)
  })
})

describe('Note', () => {
  it.each([
    ['success', '✔'],
    ['warning', '▲'],
    ['error', '✘'],
    ['intro', '•'],
    ['info', '•'],
  ] as const)('uses the %s glyph', (type, glyph) => {
    expect(lines(<Note message="hello" type={type} />)[0]).toBe(`│ ${glyph} hello`)
  })
})
