import { chmodSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { ConfigStore } from '../../src/core/config-store.js'

const mode = (path: string): number => statSync(path).mode & 0o777

describe.skipIf(process.platform === 'win32')('ConfigStore', () => {
  it('tightens a directory and token file left readable by the CLI it replaced', () => {
    const directory = join(mkdtempSync(join(tmpdir(), 'cloud-config-')), '.config', 'cloud')
    const path = join(directory, 'config.json')

    mkdirSync(directory, { recursive: true, mode: 0o755 })
    writeFileSync(path, JSON.stringify({ api_tokens: ['token'] }))
    chmodSync(directory, 0o755)
    chmodSync(path, 0o644)

    const store = new ConfigStore(path)

    expect(store.apiTokens()).toEqual(['token'])
    expect(mode(directory)).toBe(0o700)
    expect(mode(path)).toBe(0o600)
  })

  it('still loads when there is nothing to tighten', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'cloud-config-')), 'missing', 'config.json')

    expect(new ConfigStore(path).apiTokens()).toEqual([])
  })
})
