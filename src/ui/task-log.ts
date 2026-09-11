/**
 * What a running task has to say about itself.
 *
 * Prompts forks a child process and pipes a log protocol back over a socket pair, because PHP
 * cannot render a spinner and run the callback at the same time. Here the callback is just a
 * promise and Ink redraws when this store changes, so the whole mechanism is a store plus a
 * handful of push methods.
 */

export type TaskMessageType = 'success' | 'warning' | 'error'

export type TaskMessage = { type: TaskMessageType; message: string }

export type TaskSnapshot = {
  /** The dim line under the label, for what is happening right now. */
  status: string
  messages: readonly TaskMessage[]
  lines: readonly string[]
}

export type TaskLogger = {
  /** One complete line of output. */
  line: (message: string) => void
  /** A chunk that may stop mid-line, as subprocess output does. */
  write: (chunk: string) => void
  status: (message: string) => void
  success: (message: string) => void
  warning: (message: string) => void
  error: (message: string) => void
}

export type TaskStore = {
  logger: TaskLogger
  subscribe: (listener: () => void) => () => void
  snapshot: () => TaskSnapshot
}

/** Past this the older ones are no longer the reason you are watching. */
const MAX_MESSAGES = 10

const EMPTY: TaskSnapshot = { status: '', messages: [], lines: [] }

export function createTaskStore(limit: number, status = ''): TaskStore {
  const listeners = new Set<() => void>()

  let snapshot: TaskSnapshot = { ...EMPTY, status }
  let done: readonly string[] = []
  /** Whatever has arrived since the last newline, shown as the line currently being written. */
  let pending = ''

  const publish = (next: Partial<TaskSnapshot>): void => {
    snapshot = { ...snapshot, ...next }

    for (const listener of listeners) {
      listener()
    }
  }

  const visible = (): readonly string[] =>
    (pending === '' ? done : [...done, pending]).slice(-limit)

  const message = (type: TaskMessageType, text: string): void => {
    publish({ messages: [...snapshot.messages, { type, message: text }].slice(-MAX_MESSAGES) })
  }

  return {
    logger: {
      line: (text) => {
        done = [...done, text.trimEnd()]
        publish({ lines: visible() })
      },
      write: (chunk) => {
        const parts = (pending + chunk).split('\n')

        pending = parts.pop() ?? ''
        done = [...done, ...parts.map((part) => part.trimEnd())]
        publish({ lines: visible() })
      },
      status: (text) => publish({ status: text }),
      success: (text) => message('success', text),
      warning: (text) => message('warning', text),
      error: (text) => message('error', text),
    },
    subscribe: (listener) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    snapshot: () => snapshot,
  }
}

/** Handed to the callback on a headless run, so a task never has to check whether it is live. */
export const headlessLogger: TaskLogger = {
  line: () => {},
  write: () => {},
  status: () => {},
  success: () => {},
  warning: () => {},
  error: () => {},
}
