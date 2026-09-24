import { Box, useAnimation } from 'ink'
import { Text } from './Text.js'
import { useSyncExternalStore } from 'react'
import { glyph, RAIL_COLOR } from '../glyphs.js'
import type { TaskMessageType, TaskStore } from '../task-log.js'
import { truncate } from '../truncate.js'
import { CodeSpans } from './Code.js'
import { Gutter } from './Gutter.js'
import { FRAMES, INTERVAL } from './Spinner.js'
import { Rule } from './TitledBox.js'

/**
 * A long-running job reporting on itself: a spinner and label, what it is doing right now, the
 * things it wants remembered, then a rule and a window onto its own output.
 */

/** A label already ending in punctuation reads as finished, so leave it be. */
const ELLIPSIS = ['', '.', '..', '...']
const FRAMES_PER_ELLIPSIS = 10

/** A message's glyph sits in the content column and its text one space after. */
const MESSAGE_INDENT = 2

const MESSAGE_GLYPH: Record<TaskMessageType, typeof glyph.success> = {
  success: glyph.success,
  warning: glyph.warning,
  error: glyph.failure,
}

export function TaskMessages({
  messages,
  width,
}: {
  messages: readonly { type: TaskMessageType; message: string }[]
  width: number
}) {
  return messages.map((message, index) => (
    <Box key={`${message.type}-${index}`}>
      {MESSAGE_GLYPH[message.type]}
      <Text> {truncate(message.message, width - MESSAGE_INDENT)}</Text>
    </Box>
  ))
}

export type TaskProps = {
  label: string
  store: TaskStore
  /** The log window's fixed height, so the lines below it hold still. */
  limit: number
  width: number
}

export function Task({ label, store, limit, width }: TaskProps) {
  const { frame } = useAnimation({ interval: INTERVAL })
  const { status, messages, lines } = useSyncExternalStore(store.subscribe, store.snapshot)

  const ellipsis = /[.!]$/.test(label)
    ? ''
    : (ELLIPSIS[Math.floor(frame / FRAMES_PER_ELLIPSIS) % ELLIPSIS.length] ?? '')

  const hasOutput = messages.length > 0 || lines.length > 0

  return (
    <Box flexDirection="column">
      {glyph.bar}
      <Gutter symbol={<Text color="cyan">{FRAMES[frame % FRAMES.length]}</Text>}>
        <Text wrap="wrap">
          <CodeSpans text={truncate(label, width)} />
          <Text dimColor>{ellipsis}</Text>
        </Text>
        {status === '' ? null : <Text dimColor>{truncate(status, width - MESSAGE_INDENT)}</Text>}

        <TaskMessages messages={messages} width={width} />

        {/* A blank line when there is nothing yet, so the rule's arrival shifts nothing. */}
        {hasOutput ? (
          <Box height={1}>
            <Rule color={RAIL_COLOR} />
          </Box>
        ) : (
          <Box height={1} />
        )}

        {/* Padded to its full height, or everything below it moves as output arrives. */}
        {Array.from({ length: limit }, (_, row) => (
          <Text key={`log-${row}`} dimColor>
            {truncate(lines[row] ?? '', width)}
          </Text>
        ))}
      </Gutter>
    </Box>
  )
}
