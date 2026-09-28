import { renderToString } from 'ink'
import { describe, expect, it } from 'vite-plus/test'
import { fromEntry } from '../../src/models/environment-log.js'
import { LogEntry } from '../../src/ui/components/LogView.js'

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

    const output = renderToString(<LogEntry log={log} width={100} />, { columns: 120 })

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

    expect(renderToString(<LogEntry log={log} width={100} />)).not.toContain('\u001B]')
  })
})
