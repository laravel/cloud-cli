/** Viewport maths shared by the components that show a window onto a longer list. */

export type Window = { highlighted: number; firstVisible: number }

export const clampIndex = (target: number, count: number): number =>
  Math.max(0, Math.min(target, count - 1))

/** Wraps, so pressing up on the first entry lands on the last. */
export const wrapIndex = (target: number, count: number): number =>
  count === 0 ? 0 : ((target % count) + count) % count

/** Scrolls by the least needed to bring `highlighted` into view. */
export function windowFor(highlighted: number, firstVisible: number, scroll: number): Window {
  if (highlighted < firstVisible) {
    return { highlighted, firstVisible: highlighted }
  }

  if (highlighted >= firstVisible + scroll) {
    return { highlighted, firstVisible: highlighted - scroll + 1 }
  }

  return { highlighted, firstVisible }
}

/** The row the scrollbar thumb sits on, or -1 when everything fits. */
export function thumbRow(total: number, scroll: number, firstVisible: number): number {
  if (total <= scroll) {
    return -1
  }

  const maxFirst = total - scroll

  if (firstVisible === 0) {
    return 0
  }

  if (firstVisible >= maxFirst) {
    return scroll - 1
  }

  return Math.round((firstVisible / maxFirst) * (scroll - 3)) + 1
}
