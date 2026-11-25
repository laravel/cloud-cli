import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { CloudError } from '../../core/errors.js'

export default class CacheStart extends CloudCommand {
  static override description = 'Start a stopped cache'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = cli('cache:start', 'cache:start sessions --json')

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheStart)
    const { ui, client, context } = await this.begin('Start Cache', flags)

    const cache = await resolveCache(context, args.cache)

    const started = await ui.spin('Starting cache...', async () => {
      const { data } = await client.POST('/caches/{cache}/start', {
        params: { path: { cache: cache.id } },
      })

      return data === undefined ? null : CacheModel.fromResource(data.data)
    })

    if (started === null) {
      throw new CloudError(`Could not read cache \`${cache.name}\` after starting it.`)
    }

    this.respond(started)

    ui.success(`Cache \`${started.name}\` started.`)
  }
}
