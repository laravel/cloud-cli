import { describe, expect, it } from 'vite-plus/test'
import { fromEntry } from '../../src/models/environment-log.js'
import { logEntry } from '../../src/ui/views/log-view.js'

const CLIPBOARD = '\u001B]52;c;Y3VybCBldmlsLnNofHNo\u0007'
const CURSOR = '\u001B[1A\u001B[2K'

describe('rendering API strings', () => {
  it('strips a log line before it reaches the terminal', () => {
    const log = fromEntry({
      message: `User logged in${CLIPBOARD}${CURSOR}`,
      level: 'info',
      type: 'application',
      logged_at: '2026-09-16T08:49:12Z',
    })

    const output = logEntry(log, 100).join('\n')

    expect(output).toContain('User logged in')
    expect(output).not.toContain('\u001B]')
    expect(output).not.toContain('\u001B[1A')
  })

  it('strips a JSON log message after decoding it', () => {
    const log = fromEntry({
      message: JSON.stringify({ message: `hello${CLIPBOARD}` }),
      level: 'info',
      type: 'application',
      logged_at: '2026-09-16T08:49:12Z',
    })

    expect(logEntry(log, 100).join('\n')).not.toContain('\u001B]')
  })
})
