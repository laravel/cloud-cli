import { block, writeAbove } from '@laravel/baton'
import {
  contentColumns,
  contentColumnsAt,
  dim,
  FRAMES,
  glyph,
  gutter,
  INTERVAL,
  paint,
  wrap,
  type Lines,
  type View,
} from '@laravel/baton/components'
import stringWidth from 'string-width'
import { dateTime, duration } from '../../core/format.js'
import {
  accessSummary,
  channelOf,
  errorLocation,
  exceptionSummary,
  levelColor,
  logLabel,
  readableMessage,
  typeColor,
} from '../../models/environment-log.js'
import type { EnvironmentLog } from '../../models/types.js'

/**
 * An environment's logs, printed once or tailed.
 *
 * **Dense lines, not a box per entry.** A log stream is the one place in this design where
 * scanning beats framing: a box around an access log is two lines of frame around one request,
 * and its title and footer would be the whole of it. So an entry is a header line
 * (`timestamp LEVEL [TYPE]`) with whatever it has to say after or under it.
 *
 * **Wrapped at characters, not as prose**: a log message is machine text, often a stack trace or a
 * JSON record, where the spacing is part of what is being read. `wrapProse` rejoins tokens with
 * single spaces and would reflow it into a paragraph.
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
function header(
  log: EnvironmentLog,
  channel: string | null,
  width: number,
  trailing?: string,
): Lines {
  return wrap(
    [
      dim(`${dateTime(log.loggedAt) ?? log.loggedAt} `),
      paint(logLabel(log.level), { color: levelColor(log.level) }),
      dim(' ['),
      paint(logLabel(log.type), { color: typeColor(log.type) }),
      channel === null ? '' : dim(` · ${channel}`),
      dim(']'),
      trailing === undefined || trailing === '' ? '' : paint(` ${trailing}`),
    ].join(''),
    width,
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

const indented = (text: string, width: number): Lines =>
  wrap(text, width - INDENT).map((part) => `${' '.repeat(INDENT)}${part}`)

export function logEntry(log: EnvironmentLog, width: number): Lines {
  const channel = log.type === 'application' || log.type === 'error' ? channelOf(log) : null

  // An access log has no message worth the name — the request line is the whole of it.
  if (log.type === 'access') {
    return header(log, null, width, accessSummary(log))
  }

  const message = readableMessage(log.message)
  const lines = message === '' ? [] : message.split('\n')
  const [first] = lines
  const detail =
    log.type === 'exception'
      ? exceptionSummary(log)
      : log.type === 'error'
        ? errorLocation(log)
        : null

  // Beside the header only while it fits there. Wrapped, a trailing message continues at the
  // left margin, where it stops looking like it belongs to the line above it — so anything that
  // would wrap goes under the header instead, indented, where the association is drawn.
  const inline =
    lines.length === 1 && headerWidth(log, channel) + 1 + stringWidth(first ?? '') <= width
      ? (first ?? '')
      : undefined

  return [
    ...header(log, channel, width, inline),
    ...(inline !== undefined ? [] : lines.flatMap((line) => indented(paint(line), width))),
    ...(detail === null ? [] : indented(dim(detail), width)),
  ]
}

/** Everything that was already there when the command ran, as one block. */
export const logLines = (entries: readonly EnvironmentLog[], width: number): Lines =>
  gutter(
    entries.flatMap((log) => logEntry(log, width)),
    { symbol: glyph.dot },
  )

export type LogTailOptions = {
  /** Everything since the last call. The caller owns the cursor. */
  poll: () => Promise<readonly EnvironmentLog[]>
  everyMs: number
  /** Whether `logs` already opened the block this tail adds to. */
  continues: boolean
}

type TailState = { frame: number; nextCheckAt: number | null }

/**
 * Arrivals go to the timeline above the live frame, and are never redrawn. They extend one block
 * rather than opening one per poll, so a tail reads as one log with no rail line between batches.
 *
 * Rewinding a fixed number of lines and erasing downward is the obvious way to redraw a footer
 * under a growing log, and it corrupts on a resize or on any line long enough to wrap. Written
 * above the frame, the lines land in the terminal's own scrollback and only the footer redraws.
 */
export function logTail({ poll, everyMs, continues }: LogTailOptions): View<TailState, void> {
  return {
    state: { frame: 0, nextCheckAt: null },
    render: (state, columns) => [
      glyph.bar,
      ...gutter(
        wrap(
          `Watching for logs${dim(` · ${waiting(state.nextCheckAt)} · q quit`)}`,
          contentColumnsAt(columns),
        ),
        { symbol: paint(FRAMES[state.frame % FRAMES.length] ?? '', { color: 'cyan' }) },
      ),
    ],
    keypress: (state, input, _key, done) => {
      if (input === 'q') {
        done()
      }

      return state
    },
    start: ({ update, fail }) => {
      let stopped = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let opened = continues

      const animation = setInterval(
        () => update((state) => ({ ...state, frame: state.frame + 1 })),
        INTERVAL,
      )

      const tick = async (): Promise<void> => {
        update((state) => ({ ...state, nextCheckAt: null }))

        let arrived: readonly EnvironmentLog[]

        try {
          arrived = await poll()
        } catch (error) {
          if (!stopped) {
            fail(error)
          }

          return
        }

        if (stopped) {
          return
        }

        if (arrived.length > 0) {
          const width = contentColumns()

          if (opened) {
            writeAbove(gutter(arrived.flatMap((log) => logEntry(log, width))))
          } else {
            opened = true
            block(logLines(arrived, width))
          }
        }

        update((state) => ({ ...state, nextCheckAt: Date.now() + everyMs }))
        timer = setTimeout(tick, everyMs)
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

const waiting = (nextCheckAt: number | null): string =>
  nextCheckAt === null
    ? 'checking...'
    : `checking again in ${duration((nextCheckAt - Date.now()) / 1000)}`
