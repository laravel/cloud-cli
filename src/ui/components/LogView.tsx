import { Box, Static, useAnimation, useInput } from 'ink'
import { Text } from '@laravel/nib/components'
import { useEffect, useState } from 'react'
import stringWidth from 'string-width'
import { dateTime, duration } from '../../core/format.js'
import {
  accessSummary,
  channelOf,
  exceptionSummary,
  levelColor,
  logLabel,
  readableMessage,
  typeColor,
} from '../../models/environment-log.js'
import type { EnvironmentLog } from '../../models/types.js'
import { glyph } from '@laravel/nib/components'
import { isCancel } from '@laravel/nib/utils'
import { Gutter } from '@laravel/nib/components'
import { FRAMES, INTERVAL } from '@laravel/nib/components'

/**
 * An environment's logs, printed once or tailed.
 *
 * **Dense lines, not a box per entry.** A log stream is the one place in this design where
 * scanning beats framing: a box around an access log is two lines of frame around one request,
 * and its title and footer would be the whole of it. So an entry is a header line
 * (`timestamp LEVEL [TYPE]`) with whatever it has to say after or under it.
 *
 * **Wrapping is Ink's, for the reason `DataList`'s is**: a log message is machine text, often a
 * stack trace or a JSON record, where the spacing is part of what is being read. `wrapProse`
 * rejoins tokens with single spaces and would reflow it into a paragraph.
 */

/** A line of detail hangs under its header, so it reads as belonging to it. */
const INDENT = 2

/**
 * `2026-09-16 08:49:12 UTC INFO [APPLICATION · orders]`.
 *
 * The channel belongs here rather than on a line of its own: it says which log this is, the way
 * the type does, and a bare `orders` hanging under the message reads as part of it. A dense line
 * has nowhere else to put it.
 */
function Header({
  log,
  channel,
  trailing,
}: {
  log: EnvironmentLog
  channel: string | null
  trailing?: string | undefined
}) {
  return (
    <Text wrap="wrap">
      <Text dimColor>{dateTime(log.loggedAt) ?? log.loggedAt} </Text>
      <Text color={levelColor(log.level)}>{logLabel(log.level)}</Text>
      <Text dimColor> [</Text>
      <Text color={typeColor(log.type)}>{logLabel(log.type)}</Text>
      {channel === null ? null : <Text dimColor> · {channel}</Text>}
      <Text dimColor>]</Text>
      {trailing === undefined || trailing === '' ? null : <Text> {trailing}</Text>}
    </Text>
  )
}

/** What the header costs, so a message can be measured against what is left of the line. */
const headerWidth = (log: EnvironmentLog, channel: string | null): number =>
  stringWidth(dateTime(log.loggedAt) ?? log.loggedAt) +
  1 +
  stringWidth(logLabel(log.level)) +
  stringWidth(' []') +
  stringWidth(logLabel(log.type)) +
  (channel === null ? 0 : stringWidth(` · ${channel}`))

export function LogEntry({ log, width }: { log: EnvironmentLog; width: number }) {
  const channel = log.type === 'application' ? channelOf(log) : null

  // An access log has no message worth the name — the request line is the whole of it.
  if (log.type === 'access') {
    return <Header log={log} channel={null} trailing={accessSummary(log)} />
  }

  const message = readableMessage(log.message)
  const lines = message === '' ? [] : message.split('\n')
  const [first] = lines
  const detail = log.type === 'exception' ? exceptionSummary(log) : null

  // Beside the header only while it fits there. Wrapped, a trailing message continues at the
  // left margin, where it stops looking like it belongs to the line above it — so anything that
  // would wrap goes under the header instead, indented, where the association is drawn.
  const inline =
    lines.length === 1 && headerWidth(log, channel) + 1 + stringWidth(first ?? '') <= width
      ? (first ?? '')
      : undefined

  return (
    <Box flexDirection="column">
      <Header log={log} channel={channel} trailing={inline} />

      {inline !== undefined ? null : (
        <Box flexDirection="column" marginLeft={INDENT}>
          {lines.map((line, index) => (
            // A log line has no identity of its own and nothing here reorders.
            // oxlint-disable-next-line no-array-index-key
            <Text key={`line-${index}`} wrap="wrap">
              {line}
            </Text>
          ))}
        </Box>
      )}

      {detail === null ? null : (
        <Box marginLeft={INDENT}>
          <Text dimColor wrap="wrap">
            {detail}
          </Text>
        </Box>
      )}
    </Box>
  )
}

/** Everything that was already there when the command ran, as one block. */
export function LogLines({
  entries,
  width,
}: {
  entries: readonly EnvironmentLog[]
  width: number
}) {
  return (
    <Gutter symbol={glyph.dot}>
      <Box flexDirection="column" width={width}>
        {entries.map((log, index) => (
          // oxlint-disable-next-line no-array-index-key
          <LogEntry key={`log-${index}`} log={log} width={width} />
        ))}
      </Box>
    </Gutter>
  )
}

export type LogTailProps = {
  /** Everything since the last call. The caller owns the cursor. */
  poll: () => Promise<readonly EnvironmentLog[]>
  onDone: (error?: unknown) => void
  width: number
  everyMs: number
}

type Seen = { key: number; log: EnvironmentLog }

/**
 * `<Static>` is what keeps this out of cursor arithmetic. Rewinding a fixed number of lines and
 * erasing downward is the obvious way to redraw a footer under a growing log, and it corrupts on
 * a resize or on any line long enough to wrap. Ink writes a static item once, above the live
 * frame, and never touches it again: the lines land in the terminal's own scrollback and the
 * footer redraws on its own.
 */
export function LogTail({ poll, onDone, width, everyMs }: LogTailProps) {
  const { frame } = useAnimation({ interval: INTERVAL })
  const [seen, setSeen] = useState<Seen[]>([])
  const [nextCheckAt, setNextCheckAt] = useState<number | null>(null)

  useInput((input, key) => {
    if (input === 'q' || isCancel(input, key)) {
      onDone()
    }
  })

  // Empty deps on purpose: the loop keeps its own state in locals and publishes through functional
  // updaters, so it must run exactly once. See `DeployMonitor`.
  // oxlint-disable-next-line exhaustive-deps
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let next = 0

    const tick = async (): Promise<void> => {
      setNextCheckAt(null)

      let arrived: readonly EnvironmentLog[]

      try {
        arrived = await poll()
      } catch (error) {
        if (!stopped) {
          onDone(error)
        }

        return
      }

      if (stopped) {
        return
      }

      if (arrived.length > 0) {
        setSeen((all) => [...all, ...arrived.map((log) => ({ key: next++, log }))])
      }

      setNextCheckAt(Date.now() + everyMs)
      timer = setTimeout(tick, everyMs)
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
        {(entry) => (
          <Gutter key={entry.key}>
            <Box width={width}>
              <LogEntry log={entry.log} width={width} />
            </Box>
          </Gutter>
        )}
      </Static>

      {glyph.bar}
      <Gutter symbol={<Text color="cyan">{FRAMES[frame % FRAMES.length]}</Text>}>
        <Text>
          Watching for logs
          <Text dimColor>{` · ${waiting(nextCheckAt)} · q quit`}</Text>
        </Text>
      </Gutter>
    </Box>
  )
}

const waiting = (nextCheckAt: number | null): string =>
  nextCheckAt === null
    ? 'checking...'
    : `checking again in ${duration((nextCheckAt - Date.now()) / 1000)}`
