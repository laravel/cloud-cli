import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveCache } from '../../core/resolve-cache.js'

export default class CacheDelete extends CloudCommand {
  static override description = 'Delete a cache'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = cli('cache:delete', 'cache:delete --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheDelete)
    const { ui, client, context } = await this.begin('Delete Cache', flags)

    const cache = await resolveCache(context, args.cache)

    await this.destroy(
      ui,
      {
        confirm: `Delete cache \`${cache.name}\`?`,
        spinner: 'Deleting cache...',
        json: 'Cache deleted.',
        done: `Cache \`${cache.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/caches/{cache}', {
          params: { path: { cache: cache.id } },
        })
      },
    )
  }
}
