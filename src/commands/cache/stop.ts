import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { CloudError } from '../../core/errors.js'

export default class CacheStop extends CloudCommand {
  static override description = 'Stop a cache, cutting off the environments that connect to it'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = cli('cache:stop', 'cache:stop sessions --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheStop)
    const { ui, client, context } = await this.begin('Stop Cache', flags)

    const cache = await resolveCache(context, args.cache)

    // Destructive rather than a plain confirm: every environment using the cache loses it until
    // someone starts it again.
    await this.confirmDestructive(ui, `Stop cache \`${cache.name}\`?`)

    const stopped = await ui.spin('Stopping cache...', async () => {
      const { data } = await client.POST('/caches/{cache}/stop', {
        params: { path: { cache: cache.id } },
      })

      return data === undefined ? null : CacheModel.fromResource(data.data)
    })

    if (stopped === null) {
      throw new CloudError(`Could not read cache \`${cache.name}\` after stopping it.`)
    }

    this.respond(stopped)

    ui.success(`Cache \`${stopped.name}\` stopped.`)
  }
}
