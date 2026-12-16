import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vite-plus/test'
import { runCloud } from '../helpers/run-cloud.js'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

const LARAVEL_CLI = { env: () => ({ LARAVEL_CLI: '/usr/local/bin/laravel' }) }

/** What oclif printed for `--version`, which goes through `console.log` rather than stdout. */
async function versionLine(options: typeof LARAVEL_CLI | Record<string, never>): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})

  try {
    await runCloud(['--version'], {}, options)

    return log.mock.calls.map((call) => call.join(' ')).join('\n')
  } finally {
    log.mockRestore()
  }
}

describe('run by the Laravel CLI', () => {
  it('prints its version as the last word, through the init hook package.json declares', async () => {
    expect(await versionLine(LARAVEL_CLI)).toBe(`Laravel Cloud ${version}`)
  })

  it('prints the usual version when run as `cloud`', async () => {
    expect(await versionLine({})).toMatch(new RegExp(`^@laravel/cloud-cli/${version} `))
  })

  it('names itself `laravel cloud` in the hints it gives', async () => {
    const run = await runCloud(['docs', ''], {}, LARAVEL_CLI)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe('Provide something to search for: laravel cloud docs <query>.')
  })

  it('refuses to install shell completions, which only complete `cloud`', async () => {
    const run = await runCloud(['completions', 'zsh', '--print'], {}, LARAVEL_CLI)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('cannot complete laravel cloud')
    expect(run.stdout).toBe('')
  })
})
