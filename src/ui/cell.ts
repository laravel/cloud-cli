import stringWidth from 'string-width'
import { truncate } from './truncate.js'

/** Clipped to the column and padded back out to it, measured in display width. */
export const cell = (value: string, width: number): string => {
  const clipped = truncate(value, width)

  return clipped + ' '.repeat(Math.max(0, width - stringWidth(clipped)))
}
