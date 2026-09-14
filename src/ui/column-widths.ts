import stringWidth from 'string-width'

/**
 * Ported from Laravel Prompts' `DataTableRenderer`. Taking the widest cell would let one long
 * value blow out a column and squeeze the rest, so a column whose longest value exceeds twice its
 * 90th percentile is sized to the P90 instead and those few cells truncate.
 *
 * The returned widths always sum to `available` or less. Prompts' own version does not: its
 * header floor is applied after the proportional shrink and can push the total back over, which
 * is a table that overflows its box and wraps.
 */

const cellWidth = (cell: string): number =>
  Math.max(...cell.split('\n').map((line) => stringWidth(line)), 0)

export function computeColumnWidths(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  columnCount: number,
  /** Columns for cell text only — the caller subtracts its own padding, separators and frame. */
  available: number,
): number[] {
  // Headers set the floor: a column never shrinks below its own label.
  const headerWidths = Array.from({ length: columnCount }, (_, index) =>
    stringWidth(headers[index] ?? ''),
  )

  const perColumn: number[][] = Array.from({ length: columnCount }, () => [])

  for (const row of rows) {
    for (let index = 0; index < columnCount; index += 1) {
      const width = cellWidth(row[index] ?? '')

      if (width > 0) {
        perColumn[index]?.push(width)
      }
    }
  }

  const natural = perColumn.map((widths, index) => {
    const floor = headerWidths[index] ?? 0

    if (widths.length === 0) {
      return floor
    }

    const sorted = [...widths].sort((a, b) => a - b)
    const p90 = sorted[Math.max(0, Math.ceil(sorted.length * 0.9) - 1)] ?? 0
    const longest = sorted.at(-1) ?? 0

    return Math.max(floor, longest <= p90 * 2 ? longest : p90)
  })

  if (available <= 0) {
    return Array.from({ length: columnCount }, () => 1)
  }

  const totalNatural = natural.reduce((sum, width) => sum + width, 0)

  if (totalNatural <= available) {
    return natural
  }

  // Over budget: shrink proportionally, never below the header.
  const widths = natural.map((width, index) =>
    Math.max(headerWidths[index] ?? 0, Math.floor((available * width) / totalNatural)),
  )

  // Hand the rounding remainder to the widest columns first.
  let remainder = available - widths.reduce((sum, width) => sum + width, 0)
  const widest = natural.map((width, index) => ({ width, index })).sort((a, b) => b.width - a.width)

  for (const { index } of widest) {
    if (remainder <= 0) {
      break
    }

    widths[index] = (widths[index] ?? 0) + 1
    remainder -= 1
  }

  // Still over, because the headers alone cost more than the budget. Shave the widest column a
  // column at a time, floors included: a truncated header is readable and a wrapped row is not —
  // it loses its padding and leaves a bare rail line under every row.
  while (remainder < 0) {
    const target = widths.reduce(
      (best, width, index) => (width > (widths[best] ?? 0) ? index : best),
      0,
    )

    if ((widths[target] ?? 0) <= 1) {
      break
    }

    widths[target] = (widths[target] ?? 0) - 1
    remainder += 1
  }

  return widths
}
