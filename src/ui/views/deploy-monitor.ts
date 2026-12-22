import { block } from '@laravel/baton'
import {
  boxWidth,
  contentColumnsAt,
  contentWidth,
  dim,
  FRAMES,
  glyph,
  gutter,
  INTERVAL,
  paint,
  prose,
  stack,
  titledBox,
  type Lines,
  type View,
} from '@laravel/baton/components'
import { truncate } from '@laravel/baton/utils'
import { duration } from '../../core/format.js'
import { STATUS_POLL_MS } from '../../core/polling.js'
import { line } from './line.js'

/**
 * Watches an environment and says what is happening to it.
 *
 * The view owns the clock and the keys; the caller owns the fetching and hands it over as `poll`,
 * so nothing here knows what a deployment is beyond what it draws. That seam is what makes the
 * tests possible without an API behind them.
 *
 * **A finished deployment goes to the timeline as a block**, written above the live frame once and
 * never redrawn, so a session that watched three deployments ends with three boxes rather than a
 * single "last deployment" that kept being repainted.
 */

/** How often to look when nothing is happening; something happening is looked at like `deploy`. */
const IDLE_MS = 10_000

/** How long to sit with nothing happening before giving up. */
const GIVE_UP_MS = 5 * 60_000

export type RunningDeployment = {
  id: string
  title: string
  author: string | null
  status: string
  /** ISO 8601. The elapsed clock is derived at render time rather than ticked into state. */
  startedAt: string | null
}

export type FinishedDeployment = {
  id: string
  title: string
  author: string | null
  duration: string
  failureReason: string | null
  /** Which step broke and where to read its output. The caller words it; this only draws it. */
  failedStep: string | null
  failed: boolean
}

export type Poll =
  | { state: 'idle' }
  | { state: 'running'; deployment: RunningDeployment }
  | { state: 'finished'; deployment: FinishedDeployment }

export type DeployMonitorOptions = {
  /** Given the deployment being watched, if any. */
  poll: (watching: string | null) => Promise<Poll>
  /** What `o` does. Omitted when there is nowhere to go; advertised once something finished. */
  onOpen?: (() => void) | undefined
  giveUpMs?: number | undefined
}

type MonitorState = {
  frame: number
  /** How many deployments finished while watching: `o` has something to open once there is one. */
  finished: number
  running: RunningDeployment | null
  nextCheckAt: number | null
  stopAt: number | null
}

export function deployMonitor({
  poll,
  onOpen,
  giveUpMs = GIVE_UP_MS,
}: DeployMonitorOptions): View<MonitorState, void> {
  const canOpen = (state: MonitorState): boolean => onOpen !== undefined && state.finished > 0

  return {
    state: { frame: 0, finished: 0, running: null, nextCheckAt: null, stopAt: null },
    render: (state, columns) => {
      const width = contentColumnsAt(columns)
      const { running } = state

      const headline =
        running === null
          ? 'Watching for deployments'
          : line(
              [
                'Deploying ',
                [subject(running.title), { color: 'cyan' }],
                ...(running.author === null
                  ? []
                  : [' by ', [running.author, { color: 'cyan' }] as const]),
              ],
              width,
            )

      return [
        glyph.bar,
        ...gutter(
          [
            headline,
            dim(truncate(status(running, state.nextCheckAt), width)),
            '',
            dim(truncate(hint(state.stopAt, canOpen(state)), width)),
          ],
          { symbol: paint(FRAMES[state.frame % FRAMES.length] ?? '', { color: 'cyan' }) },
        ),
      ]
    },
    keypress: (state, input, _key, done) => {
      if (input === 'q') {
        done()

        return state
      }

      if (input === 'o' && canOpen(state)) {
        onOpen?.()
      }

      return state
    },
    start: ({ update, done, fail }) => {
      let stopped = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let watching: string | null = null
      let giveUpAt: number | null = Date.now() + giveUpMs

      const animation = setInterval(
        () => update((state) => ({ ...state, frame: state.frame + 1 })),
        INTERVAL,
      )

      update((state) => ({ ...state, stopAt: giveUpAt }))

      const tick = async (): Promise<void> => {
        if (giveUpAt !== null && Date.now() >= giveUpAt) {
          done()

          return
        }

        // Null reads as "checking", which is why it is set before the request rather than after.
        update((state) => ({ ...state, nextCheckAt: null }))

        let answer: Poll

        try {
          answer = await poll(watching)
        } catch (error) {
          if (!stopped) {
            fail(error)
          }

          return
        }

        if (stopped) {
          return
        }

        if (answer.state === 'running') {
          watching = answer.deployment.id
          giveUpAt = null
        } else {
          if (answer.state === 'finished') {
            block(finished(answer.deployment, boxWidth()))
          }

          watching = null
          giveUpAt = Date.now() + giveUpMs
        }

        const checkAt = Date.now() + (answer.state === 'running' ? STATUS_POLL_MS : IDLE_MS)
        const stopAt = giveUpAt

        update((state) => ({
          ...state,
          finished: state.finished + (answer.state === 'finished' ? 1 : 0),
          running: answer.state === 'running' ? answer.deployment : null,
          stopAt,
          nextCheckAt: checkAt,
        }))

        // Whichever comes first, so the countdown on screen reaches zero at the moment it acts.
        timer = setTimeout(tick, Math.max(0, Math.min(checkAt, giveUpAt ?? checkAt) - Date.now()))
      }

      void tick()

      return () => {
        stopped = true
        clearInterval(animation)
        clearTimeout(timer)
      }
    },
  }
}

const subject = (title: string): string => title.trimStart().split('\n')[0] ?? ''

function status(running: RunningDeployment | null, nextCheckAt: number | null): string {
  if (running !== null) {
    return `${duration(elapsed(running.startedAt))} ${running.status}`
  }

  return nextCheckAt === null
    ? 'Checking...'
    : `Checking again in ${duration((nextCheckAt - Date.now()) / 1000)}`
}

function hint(stopAt: number | null, canOpen: boolean): string {
  const keys = canOpen ? 'o open · q quit' : 'q quit'

  return stopAt === null
    ? keys
    : `Stops watching in ${duration((stopAt - Date.now()) / 1000)} · ${keys}`
}

const elapsed = (startedAt: string | null): number =>
  startedAt === null ? 0 : (Date.now() - Date.parse(startedAt)) / 1000

/**
 * What the monitor saw, kept. The commit message is the handle and the id trails in the border,
 * which is the grammar every other resolved value here already uses.
 */
export function finished(deployment: FinishedDeployment, width: number): Lines {
  const failed = deployment.failed
  const measure = contentWidth(width)

  return gutter(
    titledBox(
      stack(
        [
          [
            ...prose(deployment.title, measure),
            dim(
              [deployment.author, deployment.duration].filter((part) => part !== null).join(' · '),
            ),
          ],
          ...(deployment.failureReason === null ? [] : [prose(deployment.failureReason, measure)]),
          ...(deployment.failedStep === null ? [] : [prose(deployment.failedStep, measure)]),
        ],
        1,
      ),
      {
        title: failed ? 'Deployment failed' : 'Deployed',
        titleColor: failed ? 'red' : 'green',
        footer: deployment.id,
        width,
      },
    ),
    { symbol: failed ? glyph.failure : glyph.success, box: true },
  )
}
