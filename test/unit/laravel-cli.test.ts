import type { Config, Hook } from '@oclif/core'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { cloud, init, renameInHelp } from '../../src/core/laravel-cli.js'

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
    // As the manifest has them: built without `LARAVEL_CLI`.
    commands: [
      {
        id: 'cache:create',
        flags: { region: { description: 'Cache region (see cloud region:list)' } },
      },
      { id: 'region:list' },
    ],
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

  it('renames the commands the help text points to', async () => {
    const config = await loaded('/usr/local/bin/laravel')

    expect(config.commands[0]?.flags?.region.description).toBe(
      'Cache region (see laravel cloud region:list)',
    )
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
    expect(config.commands[0]?.flags?.region.description).toBe(
      'Cache region (see cloud region:list)',
    )
  })

  it('treats an empty `LARAVEL_CLI` as unset', async () => {
    const config = await loaded('')

    expect(config.bin).toBe('cloud')
  })
})

describe('cloud', () => {
  it('names Cloud the way the person typed it', () => {
    delete process.env.LARAVEL_CLI
    expect(`Run \`${cloud()} auth\``).toBe('Run `cloud auth`')

    process.env.LARAVEL_CLI = '/usr/local/bin/laravel'
    expect(`Run \`${cloud()} auth\``).toBe('Run `laravel cloud auth`')
  })
})

describe('renameInHelp', () => {
  it('renames the commands help mentions, and nothing else', () => {
    process.env.LARAVEL_CLI = '/usr/local/bin/laravel'

    const commands = [
      {
        id: 'cache:create',
        description: 'Run in the cloud, then see cloud region:list',
        flags: { region: { description: 'Cache region (see cloud region:list)' } },
      },
      { id: 'region:list', summary: 'List regions; cloud region:lists is not one' },
    ]

    renameInHelp(commands)

    expect(commands[0]?.description).toBe('Run in the cloud, then see laravel cloud region:list')
    expect(commands[0]?.flags?.region.description).toBe(
      'Cache region (see laravel cloud region:list)',
    )
    expect(commands[1]?.summary).toBe('List regions; cloud region:lists is not one')
  })

  it("renames once when an alias shares its command's flags", () => {
    process.env.LARAVEL_CLI = '/usr/local/bin/laravel'

    // oclif lists an alias as `{ ...command, id: alias }`, so both entries hold one `flags` object.
    const command = {
      id: 'application:create',
      flags: { region: { description: 'Application region (see cloud region:list)' } },
    }

    renameInHelp([command, { ...command, id: 'app:create' }, { id: 'region:list' }])

    expect(command.flags.region.description).toBe(
      'Application region (see laravel cloud region:list)',
    )
  })
})
