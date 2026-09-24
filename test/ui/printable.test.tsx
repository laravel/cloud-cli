import { renderToString } from 'ink'
import { describe, expect, it } from 'vite-plus/test'
import { fromEntry } from '../../src/models/environment-log.js'
import { CodeBlock } from '../../src/ui/components/CodeBlock.js'
import { DataList } from '../../src/ui/components/DataList.js'
import { LogEntry } from '../../src/ui/components/LogView.js'
import { printable } from '../../src/ui/printable.js'

const CLIPBOARD = '\u001B]52;c;Y3VybCBldmlsLnNofHNo\u0007'
const LINK = '\u001B]8;;https://evil.test\u001B\\docs\u001B]8;;\u001B\\'
const CURSOR = '\u001B[1A\u001B[2K'

describe('printable', () => {
  it('leaves ordinary text alone', () => {
    expect(printable('Call to a member function\n\tformat() on null')).toBe(
      'Call to a member function\n\tformat() on null',
    )
  })

  it('removes whole sequences, not just the escape', () => {
    expect(printable(`a${CLIPBOARD}b`)).toBe('ab')
    expect(printable(`see ${LINK}`)).toBe('see docs')
    expect(printable(`ok${CURSOR}`)).toBe('ok')
  })

  it('removes stray controls, DEL and C1', () => {
    expect(printable('a\u0007b\rc\u007Fd\u0085e')).toBe('abcde')
    expect(printable('red\u009B31m text')).toBe('red text')
  })
})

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

  it('strips a data list value', () => {
    const output = renderToString(<DataList entries={[['Name', `app${LINK}`]]} width={60} />)

    expect(output).toContain('appdocs')
    expect(output).not.toContain('\u001B]')
  })

  it('strips command output', () => {
    const output = renderToString(
      <CodeBlock code={`Migrated${CLIPBOARD}`} language="result" width={60} />,
    )

    expect(output).toContain('Migrated')
    expect(output).not.toContain('\u001B]')
  })
})
