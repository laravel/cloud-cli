import { Text } from 'ink'
import { highlight } from 'cli-highlight'
import { glyph } from '../glyphs.js'
import { wrapLines } from '../wrap.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Code, or what running it produced.
 *
 * Prompts wraps the source, prepends `<?php` so the tokeniser will enter PHP mode, highlights,
 * then strips the opening tag back off. highlight.js needs no such thing, so the source is
 * wrapped and handed straight over.
 */

export type CodeBlockProps = {
  code: string
  /** `php` is highlighted and titled Code; anything else is output, shown as it came. */
  language?: string
  width: number
}

/** The box's padding and right border. */
const CHROME = 2

export function CodeBlock({ code, language = 'php', width }: CodeBlockProps) {
  const isCode = language === 'php'

  // Wrapped before highlighting, or the escape sequences would be counted as width.
  const wrapped = wrapLines(code.trim(), width - CHROME)
    .map((line) => line.text)
    .join('\n')

  const rendered = isCode ? highlight(wrapped, { language }) : wrapped

  return (
    <Gutter isBox={true} symbol={isCode ? glyph.prompt : glyph.success}>
      <TitledBox title={isCode ? 'Code' : 'Result'} width={width}>
        {rendered.split('\n').map((line, index) => (
          <Text key={`line-${index}`}>{line}</Text>
        ))}
      </TitledBox>
    </Gutter>
  )
}
