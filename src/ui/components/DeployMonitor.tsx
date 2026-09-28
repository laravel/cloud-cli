import { Box, Static, useAnimation, useInput } from 'ink'
import { Text } from '@laravel/nib/components'
import { useEffect, useState } from 'react'
import { duration } from '../../core/format.js'
import { STATUS_POLL_MS } from '../../core/polling.js'
import { glyph } from '@laravel/nib/components'
import { isCancel } from '@laravel/nib/utils'
import { truncate } from '@laravel/nib/utils'
import { Gutter } from '@laravel/nib/components'
import { Prose } from '@laravel/nib/components'
import { FRAMES, INTERVAL } from '@laravel/nib/components'
import { contentWidth, TitledBox } from '@laravel/nib/components'

/**
 * Watches an environment and says what is happening to it.
 *
 * The component owns the clock and the keys; the caller owns the fetching and hands it over as
 * `poll`, so nothing here knows what a deployment is beyond what it draws. That seam is what makes
 * the tests possible without an API behind them.
 *
 * **A finished deployment goes in `<Static>`**, so it is written above the live frame once and
 * never redrawn. They survive the unmount, so a session that watched three deployments ends with
 * three boxes on the timeline rather than a single "last deployment" that kept being repainted.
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

export type DeployMonitorProps = {
  /** Given the deployment being watched, if any. */
  poll: (watching: string | null) => Promise<Poll>
  /** Null until there is something worth opening, which is also when the key is advertised. */
  onOpen: (() => void) | null
  /** Called with nothing when the watch is over, and with an error when polling failed. */
  onDone: (error?: unknown) => void
  /** The measure for the live lines, and the fixed box width for a finished deployment. */
  width: number
  boxWidth: number
  giveUpMs?: number | undefined
}

export function DeployMonitor({
  poll,
  onOpen,
  onDone,
  width,
  boxWidth,
  giveUpMs = GIVE_UP_MS,
}: DeployMonitorProps) {
  const { frame } = useAnimation({ interval: INTERVAL })
  // `Static` wants a mutable array, so the list is one — every write here goes through a
  // functional updater and builds a fresh one anyway.
  const [seen, setSeen] = useState<FinishedDeployment[]>([])
  const [running, setRunning] = useState<RunningDeployment | null>(null)
  const [nextCheckAt, setNextCheckAt] = useState<number | null>(null)
  const [stopAt, setStopAt] = useState<number | null>(null)

  const canOpen = onOpen !== null && seen.length > 0

  useInput((input, key) => {
    if (input === 'q' || isCancel(input, key)) {
      onDone()

      return
    }

    if (input === 'o' && canOpen) {
      onOpen()
    }
  })

  // Empty deps on purpose: the loop holds its own state in locals and publishes through functional
  // updaters, so it must run exactly once. Listing the props would restart the polling — and with
  // it the give-up clock — on any re-render that happened to hand over a new closure.
  // oxlint-disable-next-line exhaustive-deps
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let watching: string | null = null
    let giveUpAt: number | null = Date.now() + giveUpMs

    setStopAt(giveUpAt)

    const tick = async (): Promise<void> => {
      if (giveUpAt !== null && Date.now() >= giveUpAt) {
        onDone()

        return
      }

      // Null reads as "checking", which is why it is set before the request rather than after.
      setNextCheckAt(null)

      let answer: Poll

      try {
        answer = await poll(watching)
      } catch (error) {
        if (!stopped) {
          onDone(error)
        }

        return
      }

      if (stopped) {
        return
      }

      if (answer.state === 'running') {
        watching = answer.deployment.id
        giveUpAt = null
        setRunning(answer.deployment)
      } else {
        if (answer.state === 'finished') {
          const finished = answer.deployment

          setSeen((all) => [...all, finished])
        }

        watching = null
        giveUpAt = Date.now() + giveUpMs
        setRunning(null)
      }

      setStopAt(giveUpAt)

      const checkAt = Date.now() + (answer.state === 'running' ? STATUS_POLL_MS : IDLE_MS)

      setNextCheckAt(checkAt)

      // Whichever comes first, so the countdown on screen reaches zero at the moment it acts.
      timer = setTimeout(tick, Math.max(0, Math.min(checkAt, giveUpAt ?? checkAt) - Date.now()))
    }

    void tick()

    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])

  return (
    <Box flexDirection="column">
      <Static items={seen}>
        {(deployment) => <Finished key={deployment.id} deployment={deployment} width={boxWidth} />}
      </Static>

      {glyph.bar}
      <Gutter symbol={<Text color="cyan">{FRAMES[frame % FRAMES.length]}</Text>}>
        {running === null ? (
          <Text>Watching for deployments</Text>
        ) : (
          <Text wrap="truncate-end">
            Deploying <Text color="cyan">{running.title}</Text>
            {running.author === null ? null : (
              <>
                {' by '}
                <Text color="cyan">{running.author}</Text>
              </>
            )}
          </Text>
        )}

        <Text dimColor>{truncate(status(running, nextCheckAt), width)}</Text>

        <Box height={1} />

        <Text dimColor>{truncate(hint(stopAt, canOpen), width)}</Text>
      </Gutter>
    </Box>
  )
}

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
function Finished({ deployment, width }: { deployment: FinishedDeployment; width: number }) {
  const failed = deployment.failed

  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter symbol={failed ? glyph.failure : glyph.success} isBox={true}>
        <TitledBox
          title={failed ? 'Deployment failed' : 'Deployed'}
          titleColor={failed ? 'red' : 'green'}
          footer={deployment.id}
          width={width}
        >
          <Prose text={deployment.title} width={contentWidth(width)} />
          <Text dimColor>
            {[deployment.author, deployment.duration].filter((part) => part !== null).join(' · ')}
          </Text>
          {deployment.failureReason === null ? null : (
            <Box marginTop={1}>
              <Prose text={deployment.failureReason} width={contentWidth(width)} />
            </Box>
          )}
          {deployment.failedStep === null ? null : (
            <Box marginTop={1}>
              <Prose text={deployment.failedStep} width={contentWidth(width)} />
            </Box>
          )}
        </TitledBox>
      </Gutter>
    </Box>
  )
}
