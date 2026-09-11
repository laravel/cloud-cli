import { renderToString, Text } from 'ink'
import type { ReactNode } from 'react'
import { CLOSE_CAP, OPEN_CAP } from './theme.js'

/**
 * The only place human-facing output reaches the terminal.
 *
 * Nothing else may write to stdout for humans. Keeping one door is what makes the JSON/human
 * split enforceable and what lets a mounted Ink view take over the terminal safely — the PHP gets
 * away with scattered writes only because each Prompts renderer writes and forgets.
 *
 * One-shot blocks go through `renderToString`, so a static command never mounts a reconciler.
 * Live views (the interactive table, the deployment monitor, the log tail) mount properly.
 */

let suppressed = false
let wroteFirstBlock = false

/** Set once from the oclif `init` hook. Port of the `SuppressOutputIfJson` middleware. */
export function setSuppressed(value: boolean): void {
  suppressed = value
}

export function isSuppressed(): boolean {
  return suppressed
}

/** Test seam: the PHP suite has the same problem with its static `Renderer::$suppressOutput`. */
export function resetOutput(): void {
  suppressed = false
  wroteFirstBlock = false
}

/**
 * `||` rather than `??`: a pty can report 0 columns, and a zero width collapses every box.
 * Treat anything falsy as unknown.
 */
export function columns(): number {
  return process.stdout.columns || 80
}

const write = (value: string): void => {
  if (suppressed) {
    return
  }

  process.stdout.write(value)
}

export function toText(node: ReactNode): string {
  return renderToString(node, { columns: columns() })
}

/**
 * Writes one block, preceded by a bare rail line separating it from the previous block. The
 * first block instead opens the timeline with `╭`.
 */
export function writeBlock(node: ReactNode): void {
  if (suppressed) {
    return
  }

  if (wroteFirstBlock) {
    write(`${toText(<Text dimColor>│</Text>)}\n`)
  } else {
    write(`${toText(<Text dimColor>{OPEN_CAP}</Text>)}\n`)
    wroteFirstBlock = true
  }

  write(`${toText(node)}\n`)
}

/** Closes the timeline. Every command ends with one. */
export function closeTimeline(): void {
  if (suppressed) {
    return
  }

  write(`${toText(<Text dimColor>{CLOSE_CAP}</Text>)}\n`)
}
