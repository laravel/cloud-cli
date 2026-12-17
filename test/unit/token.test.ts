import { describe, expect, it, vi } from 'vite-plus/test'
import { resolveApiToken } from '../../src/core/token.js'
import { headlessUi } from '../../src/ui/headless.js'
import type { ConfigStore } from '../../src/core/config-store.js'
import type { Ui } from '../../src/ui/headless.js'

/**
 * Picking an organization is the first thing every command does, and with several tokens stored it
 * is a prompt plus one request per token. A command that runs another — opening a row in
 * `application:list` — must not pay for that twice, and must not ask the same question twice.
 *
 * The module remembers the choice for the process, so these assertions run in order on purpose.
 */

const TOKENS = ['token-a', 'token-b']

const fetched: string[] = []

const select = vi.fn(async () => TOKENS[0] ?? '')

const config = {
  apiTokens: () => TOKENS,
  setApiTokens: () => {},
  path: '/dev/null',
} as unknown as ConfigStore

const ui: Ui = { ...headlessUi, select, spin: (_label, work) => work() }

vi.stubGlobal('fetch', async (input: Request | string | URL, init?: RequestInit) => {
  const token = String(new Request(input, init).headers.get('authorization')).replace('Bearer ', '')

  fetched.push(token)

  return new Response(
    JSON.stringify({
      data: { id: `org-${token}`, type: 'organizations', attributes: { name: token, slug: token } },
    }),
    { status: 200, headers: { 'Content-Type': 'application/vnd.api+json' } },
  )
})

describe('resolveApiToken', () => {
  it('asks once per process, however many commands run', async () => {
    const context = { config, ui, interactive: true }

    const first = await resolveApiToken(context)
    const second = await resolveApiToken(context)

    expect(second).toBe(first)
    expect(select).toHaveBeenCalledTimes(1)

    // Two tokens, looked up once between them — not once per command.
    expect(fetched).toEqual(TOKENS)
  })

  it('still answers afresh when an organization is named', async () => {
    fetched.length = 0

    const token = await resolveApiToken({ config, ui, interactive: true, organization: 'token-b' })

    expect(token).toBe('token-b')
    expect(select).not.toHaveBeenCalled()

    // Named is a different question, so the remembered answer is not reused.
    expect(fetched).toEqual(TOKENS)
  })

  it('keeps a named organization for the commands the first one opens', async () => {
    // `runSubcommand` hands a `*:get` no flags, so `application:list --organization=…` opening a
    // row would otherwise ask which organization all over again.
    fetched.length = 0

    const token = await resolveApiToken({ config, ui, interactive: true })

    expect(token).toBe('token-b')
    expect(select).not.toHaveBeenCalled()
    expect(fetched).toEqual([])
  })
})
