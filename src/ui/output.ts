import { ask, block, show } from '@laravel/baton'
import { contentColumns, Interrupted, type View } from '@laravel/baton/components'
import { registerLanguage } from '@laravel/baton/highlight'
import php from 'highlight.js/lib/languages/php'
import type { EnvironmentLog } from '../models/types.js'
import { daydream as daydreamView, type DaydreamOptions } from './views/daydream.js'
import { docsView, visitOf, type DocsViewOptions, type DocsVisit } from './views/docs.js'
import {
  deployMonitor as deployMonitorView,
  type DeployMonitorOptions,
} from './views/deploy-monitor.js'
import { signInPrompt, type SignInOptions } from './views/sign-in.js'
import { logLines, logTail as logTailView, type LogTailOptions } from './views/log-view.js'
import { watchtower as watchtowerView, type WatchtowerOptions } from './views/watchtower.js'

/**
 * Baton's surface plus the views only Cloud has. Everything reaches the terminal through Baton's
 * screen, so these take the same turns as its prompts and spinners.
 */
export * from '@laravel/baton'

// `tinker` shows the PHP it runs. Registered here because only a run with a person watching loads
// this module.
registerLanguage('php', php)

/** Everything that was already in the window, as one block. */
export function logs(entries: readonly EnvironmentLog[]): void {
  if (entries.length === 0) {
    return
  }

  block(logLines(entries, contentColumns()))
}

/** Tails until `q`, Ctrl-C, or a failed fetch. */
export async function logTail(options: LogTailOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  await watch(logTailView(options))
}

/** Waits for the browser's callback or a pasted redirect URL, whichever comes first. */
export function signIn(options: SignInOptions): Promise<string | null> {
  return ask(signInPrompt(options))
}

/** Watches an environment until there is nothing left to watch, `q` is pressed, or polling fails. */
export async function deployMonitor(options: DeployMonitorOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  await watch(deployMonitorView(options))
}

const ALTERNATE_SCREEN = '\u001B[?1049h'
const MAIN_SCREEN = '\u001B[?1049l'
const HOME = '\u001B[H'

/**
 * An environment on the whole screen until `q`.
 *
 * Drawn off the timeline: it takes the terminal's alternate screen, so what was on screen before
 * comes back untouched when it closes and the timeline carries on under the intro.
 */
export async function watchtower(options: WatchtowerOptions): Promise<void> {
  await fullScreen(watchtowerView(options))
}

/** The organization as a sky, until any key. Off the timeline for the reason `watchtower` is. */
export async function daydream(options: DaydreamOptions): Promise<void> {
  await fullScreen(daydreamView(options))
}

/** Search and read the docs until Escape or `q`. Off the timeline for the reason `watchtower` is. */
export async function docs(options: DocsViewOptions): Promise<DocsVisit | undefined> {
  return fullScreen(docsView(options), visitOf)
}

/** `interrupted` is the answer Ctrl-C gives, from the state it left. */
async function fullScreen<State, Result = void>(
  view: View<State, Result>,
  interrupted?: (state: State) => Result,
): Promise<Result | undefined> {
  if (!process.stdout.isTTY) {
    return undefined
  }

  // Ahead of the exit handler that draws the closing cap, so a run that dies mid-watch still
  // hands the terminal back and the cap lands on the main screen rather than in the one leaving.
  const leave = (): void => {
    process.stdout.write(MAIN_SCREEN)
  }

  process.prependListener('exit', leave)
  process.stdout.write(`${ALTERNATE_SCREEN}${HOME}`)

  try {
    return await watch(view, interrupted)
  } finally {
    process.off('exit', leave)
    leave()
  }
}

/**
 * A watch ends the way `q` ends it on Ctrl-C too. It is a command's whole body, not a question,
 * so there is nothing to abandon — what was watched is still worth its closing line.
 */
async function watch<State, Result = void>(
  view: View<State, Result>,
  interrupted?: (state: State) => Result,
): Promise<Result | undefined> {
  try {
    return await show(view)
  } catch (error) {
    if (!(error instanceof Interrupted)) {
      throw error
    }

    return interrupted?.((error as Interrupted<State>).state)
  }
}

export type {
  DaydreamOptions,
  DeployMonitorOptions,
  DocsViewOptions,
  DocsVisit,
  LogTailOptions,
  SignInOptions,
  WatchtowerOptions,
}
export type { FinishedDeployment, Poll, RunningDeployment } from './views/deploy-monitor.js'
