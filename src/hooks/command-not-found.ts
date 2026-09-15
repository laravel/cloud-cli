import type { Hook } from '@oclif/core'
import { EXIT_CODES } from '../core/exit-codes.js'
import { isInteractive, wantsJson } from '../core/interactivity.js'
import { writeErrorJson } from '../core/json-output.js'

/**
 * A mistyped command — the most common error anyone will hit, and the only one that used to be
 * drawn by something other than us.
 *
 * `@oclif/plugin-not-found` did this, and dropping it took `@inquirer/prompts` with it: a second
 * prompt library reading stdin and writing stdout beside Ink is the interleaving problem that made
 * this a one-renderer CLI in the first place. It also printed a warning *and* an error for one
 * event, in oclif's ` › ` chrome, outside the timeline.
 *
 * Exit code 127 is the shell's for a command that does not exist, and that is what this is.
 */

/** Levenshtein, iterative with a single row — enough for a hundred-odd short ids. */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)

  for (let i = 0; i < a.length; i += 1) {
    const current = [i + 1]

    for (let j = 0; j < b.length; j += 1) {
      const substitution = (previous[j] ?? 0) + (a[i] === b[j] ? 0 : 1)

      current.push(Math.min(substitution, (previous[j + 1] ?? 0) + 1, (current[j] ?? 0) + 1))
    }

    previous = current
  }

  return previous[b.length] ?? 0
}

/**
 * The nearest command, or null when nothing is close enough to be worth offering.
 *
 * The cap matters: without it `cloud xyzzy` suggests whatever happens to be least unlike it, which
 * reads as a guess rather than a correction.
 */
function closest(typed: string, ids: readonly string[]): string | null {
  const limit = Math.max(2, Math.floor(typed.length / 3))

  let best: { id: string; score: number } | null = null

  for (const id of ids) {
    const score = distance(typed, id)

    if (score <= limit && (best === null || score < best.score)) {
      best = { id, score }
    }
  }

  return best?.id ?? null
}

const hook: Hook<'command_not_found'> = async function (options) {
  const hidden = new Set(options.config.commands.filter((c) => c.hidden).map((c) => c.id))
  const ids = [
    ...options.config.commandIDs,
    ...options.config.commands.flatMap((c) => c.aliases),
  ].filter((id) => !hidden.has(id))

  const typed = options.id
  const suggestion = closest(typed, ids)
  const message = `${typed} is not a cloud command.`

  if (wantsJson(process.argv)) {
    writeErrorJson({
      message: suggestion === null ? message : `${message} Did you mean ${suggestion}?`,
      code: 'command_not_found',
    })

    return process.exit(EXIT_CODES.notFound)
  }

  const ui = await import('../ui/output.js')

  ui.error(message)

  if (suggestion === null) {
    ui.info('Run `cloud commands` to see everything this CLI can do.')

    return process.exit(EXIT_CODES.notFound)
  }

  if (!isInteractive(process.argv)) {
    ui.info(`Did you mean \`cloud ${suggestion}\`?`)

    return process.exit(EXIT_CODES.notFound)
  }

  const run = await ui.confirm({ label: `Did you mean ${suggestion}?`, defaultValue: true })

  if (!run) {
    return process.exit(EXIT_CODES.notFound)
  }

  // Whatever followed the typo is its arguments; the suggestion takes them unchanged.
  const argv = options.argv ?? []

  return this.config.runCommand(suggestion, [...argv])
}

export default hook
