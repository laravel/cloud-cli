import type { Config, Hook } from '@oclif/core'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { init } from '../../src/core/laravel-cli.js'

const original = process.env.LARAVEL_CLI

afterEach(() => {
  if (original === undefined) {
    delete process.env.LARAVEL_CLI
  } else {
    process.env.LARAVEL_CLI = original
  }
})

/** What `init` leaves of a config oclif loaded for `cloud`, run with `laravel` set or not. */
async function loaded(laravel: string | undefined) {
  if (laravel === undefined) {
    delete process.env.LARAVEL_CLI
  } else {
    process.env.LARAVEL_CLI = laravel
  }

  const config = {
    bin: 'cloud',
    binAliases: undefined as string[] | undefined,
    version: '1.2.3',
    userAgent: '@laravel/cloud-cli/1.2.3 darwin-arm64 node-v24.18.0',
  }

  await init.call({} as Hook.Context, {
    argv: [],
    config: config as unknown as Config,
    context: {} as Hook.Context,
    id: undefined,
  })

  return config
}

describe('init', () => {
  it('names the command `laravel cloud` when the Laravel CLI runs it', async () => {
    const config = await loaded('/usr/local/bin/laravel')

    expect(config.bin).toBe('laravel cloud')
    expect(config.userAgent).toBe('Laravel Cloud 1.2.3')
  })

  it('keeps `cloud` as an alias, so `CLOUD_*` variables still apply', async () => {
    const config = await loaded('/usr/local/bin/laravel')

    expect(config.binAliases).toEqual(['cloud'])
  })

  it('changes nothing when run as `cloud`', async () => {
    const config = await loaded(undefined)

    expect(config.bin).toBe('cloud')
    expect(config.binAliases).toBeUndefined()
    expect(config.userAgent).toBe('@laravel/cloud-cli/1.2.3 darwin-arm64 node-v24.18.0')
  })
})
