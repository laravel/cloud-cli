import type { ReactNode } from 'react'
import { columns } from '../render.js'
import { BOX_WIDTH } from '../theme.js'
import { TitledBox } from './TitledBox.js'

/**
 * The timeline's box for a resolved value: the label sits in the top border and the identifier is
 * right-aligned in the bottom border.
 *
 * A fixed width rather than one that grows to its longest line, so boxes share a rhythm down the
 * timeline; content wraps instead of widening the box. The `4` is the gutter the box sits inside,
 * so it narrows correctly on a small terminal.
 */

export type ThemeBoxProps = {
  label?: string | undefined
  /** A dim identifier for the bottom border, e.g. a resource id. */
  info?: string | undefined
  children: ReactNode
}

export function ThemeBox({ label, info, children }: ThemeBoxProps) {
  return (
    <TitledBox title={label} footer={info} width={Math.min(BOX_WIDTH, columns() - 4)}>
      {children}
    </TitledBox>
  )
}
