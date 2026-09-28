import { registerLanguage } from '@laravel/nib/highlight'
import php from 'highlight.js/lib/languages/php'
import { render } from 'ink'
import {
  boxWidth,
  contentColumns,
  screenInUse,
  withScreen,
  writeBlock,
} from '@laravel/nib/components'
import type { EnvironmentLog } from '../models/types.js'
import type { FinishedDeployment, Poll, RunningDeployment } from './components/DeployMonitor.js'
import { DeployMonitor } from './components/DeployMonitor.js'
import { LogLines, LogTail } from './components/LogView.js'
import { WatchtowerView, type WatchtowerProps } from './components/Watchtower.js'

/**
 * nib's surface plus the views only Cloud has. Everything reaches the terminal through nib's
 * screen, so these take the same turns as its prompts and spinners.
 */
export * from '@laravel/nib'

// `tinker` shows the PHP it runs. Registered here because only a run with a person watching loads
// this module.
registerLanguage('php', php)

/** Everything that was already in the window, as one block. */
export function logs(entries: readonly EnvironmentLog[]): void {
  writeBlock(<LogLines entries={entries} width={contentColumns()} />)
}

export type LogTailOptions = {
  /** Everything since the last call. The caller owns the cursor. */
  poll: () => Promise<readonly EnvironmentLog[]>
  everyMs: number
}

/** Tails until `q`, Ctrl-C, or a failed fetch. Cannot nest, for `deployMonitor`'s reason. */
export async function logTail(options: LogTailOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  if (screenInUse()) {
    throw new Error('Cannot tail logs while another view is on screen.')
  }

  let signal: (error?: unknown) => void = () => {}

  const watched = new Promise<void>((resolve, reject) => {
    signal = (error) => {
      if (error === undefined) {
        resolve()

        return
      }

      reject(error)
    }
  })

  return withScreen(
    () =>
      render(
        <LogTail
          poll={options.poll}
          onDone={signal}
          width={contentColumns()}
          everyMs={options.everyMs}
        />,
        { exitOnCtrlC: false },
      ),
    () => watched,
  )
}

export type DeployMonitorOptions = {
  poll: (watching: string | null) => Promise<Poll>
  /** What `o` does. Omitted when there is nowhere to go. */
  onOpen?: (() => void) | undefined
  giveUpMs?: number | undefined
}

/**
 * Watches an environment until there is nothing left to watch, `q` is pressed, or polling fails.
 *
 * Unlike `spin` and `task` this cannot run beneath another view: its promise is resolved by the
 * component, so a call that did not own the screen would draw nothing and wait for ever. It is a
 * command's whole body, never a step inside one, so saying so is cheaper than making it possible.
 */
export async function deployMonitor(options: DeployMonitorOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  if (screenInUse()) {
    throw new Error('Cannot watch deployments while another view is on screen.')
  }

  let signal: (error?: unknown) => void = () => {}

  const watched = new Promise<void>((resolve, reject) => {
    signal = (error) => {
      if (error === undefined) {
        resolve()

        return
      }

      reject(error)
    }
  })

  return withScreen(
    () =>
      render(
        <DeployMonitor
          poll={options.poll}
          onOpen={options.onOpen ?? null}
          onDone={signal}
          width={contentColumns()}
          boxWidth={boxWidth()}
          giveUpMs={options.giveUpMs}
        />,
        { exitOnCtrlC: false },
      ),
    () => watched,
  )
}

export type WatchtowerOptions = Omit<WatchtowerProps, 'onDone'>

const ALTERNATE_SCREEN = '\u001B[?1049h'
const MAIN_SCREEN = '\u001B[?1049l'

/**
 * An environment on the whole screen until `q`.
 *
 * The one view drawn off the timeline: it takes the terminal's alternate screen, so what was on
 * screen before comes back untouched when it closes and the timeline carries on under the intro.
 * Cannot nest, for `deployMonitor`'s reason.
 */
export async function watchtower(options: WatchtowerOptions): Promise<void> {
  if (!process.stdout.isTTY) {
    return
  }

  if (screenInUse()) {
    throw new Error('Cannot open the watchtower while another view is on screen.')
  }

  let signal: () => void = () => {}

  const watched = new Promise<void>((resolve) => {
    signal = resolve
  })

  // Ahead of the exit handler that draws the closing cap, so a run that dies mid-watch still
  // hands the terminal back and the cap lands on the main screen rather than in the one leaving.
  const leave = (): void => {
    process.stdout.write(MAIN_SCREEN)
  }

  return withScreen(
    () => {
      process.prependListener('exit', leave)
      process.stdout.write(ALTERNATE_SCREEN)

      return render(<WatchtowerView {...options} onDone={signal} />, { exitOnCtrlC: false })
    },
    () => watched,
    () => {
      process.off('exit', leave)
      leave()
    },
  )
}

export type { FinishedDeployment, Poll, RunningDeployment }
