// oxlint-disable-next-line no-restricted-imports
import { Text as InkText } from 'ink'
import { Children, type ComponentProps } from 'react'
import { printable } from '../printable.js'

/**
 * Ink's `Text`, with its string children made safe to print.
 *
 * Every string on screen is a child of a `Text`, so this is the one place an API value can be
 * cleaned before it reaches the terminal without touching `--json`, which must carry it as sent.
 * Ink applies color after squashing children, so our own styling is unaffected. The lint config
 * forbids importing Ink's `Text` anywhere else.
 */
export function Text({ children, ...props }: ComponentProps<typeof InkText>) {
  return (
    <InkText {...props}>
      {Children.map(children, (child) => (typeof child === 'string' ? printable(child) : child))}
    </InkText>
  )
}
