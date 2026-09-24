// oxlint-disable-next-line no-restricted-imports -- highlighted lines carry our own escapes
import { Text as InkText } from 'ink'
import { glyph } from '../glyphs.js'
import { canHighlight, highlight } from '../highlight.js'
import { printable } from '../printable.js'
import { wrapLines } from '../wrap.js'
import { Gutter } from './Gutter.js'
import { TitledBox } from './TitledBox.js'

/**
 * Code, or what running it produced.
 *
 * The source is wrapped and handed straight to the highlighter, which needs no opening tag to
 * recognize the language.
 */

export type CodeBlockProps = {
  code: string
  /** A language `highlight.ts` registers is highlighted and titled Code; anything else is output, shown as it came. */
  language?: string
  /** Output's title, when `Result` does not say whose it is. */
  title?: string
  /** Output's gutter glyph: `idle` for a step that never ran, so it reads as absent, not as news. */
  state?: CodeBlockState
  footer?: string
  /** Drawn dim in place of the body when there is nothing to show. Absent, the box has no body. */
  empty?: string
  width: number
}

export type CodeBlockState = 'success' | 'failure' | 'idle'

const STATE_GLYPH = {
  success: glyph.success,
  failure: glyph.failure,
  idle: glyph.idle,
}

/** The box's padding and right border. */
export const CHROME = 2

export function CodeBlock({
  code,
  language = 'php',
  title,
  state = 'success',
  footer,
  empty,
  width,
}: CodeBlockProps) {
  const isCode = canHighlight(language)

  // Wrapped before highlighting, or the escape sequences would be counted as width.
  // Cleaned here rather than by `Text`, since the highlighted lines carry escapes of our own.
  const source = printable(code).trim()
  const wrapped = wrapLines(source, width - CHROME)
    .map((line) => line.text)
    .join('\n')

  const rendered = isCode ? highlight(wrapped, language) : wrapped
  // Nothing to show is `empty` or no body at all, never one blank line.
  const lines = source === '' ? [] : rendered.split('\n')

  return (
    <Gutter isBox={true} symbol={isCode ? glyph.prompt : STATE_GLYPH[state]}>
      <TitledBox title={isCode ? 'Code' : (title ?? 'Result')} footer={footer} width={width}>
        {lines.length === 0 && empty !== undefined ? <InkText dimColor>{empty}</InkText> : null}
        {lines.map((line, index) => (
          // Ink gives an empty Text no height, which would close up the blank lines output uses.
          <InkText key={`line-${index}`}>{line === '' ? ' ' : line}</InkText>
        ))}
      </TitledBox>
    </Gutter>
  )
}
