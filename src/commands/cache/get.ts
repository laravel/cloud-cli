import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { plural, recordLines, timestamp } from '../../core/format.js'
import type { Cache } from '../../models/types.js'
import { maskConnection } from '../../core/sensitive.js'

export default class CacheGet extends CloudCommand {
  static override description = 'Get cache details'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = cli('cache:get', 'cache:get my-cache --json')

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheGet)
    const { ui, context } = await this.begin('Cache Details', flags)

    const cache = await resolveCache(context, args.cache, { announce: false })
    const reveal = flags['show-sensitive'] === true

    this.respond(cache)

    ui.details([
      { label: 'Name', value: cache.name },
      { label: 'ID', value: cache.id },
      { label: 'Type', value: cache.type },
      { label: 'Status', value: cache.status },
      { label: 'Region', value: cache.region },
      { label: 'Size', value: cache.size },
      { label: 'Auto Upgrade', value: cache.autoUpgradeEnabled ? 'Yes' : 'No' },
      { label: 'Public', value: cache.isPublic ? 'Yes' : 'No' },
      ...(cache.publicAccessStatus === null
        ? []
        : [{ label: 'Public Endpoint', value: cache.publicAccessStatus }]),
      { label: 'Eviction Policy', value: cache.evictionPolicy },
      { label: 'Scale To Zero', value: scaleToZero(cache) },
      { label: 'Connection', value: recordLines(maskConnection(cache.connection, reveal)) },
      { label: 'Created At', value: timestamp(cache.createdAt) },
    ])
  }
}

/**
 * The setting reads as one thing and is two fields, so it is printed as one: the delay when it is
 * on, because the number is the whole of what there is to know, and `No` when it is off.
 */
const scaleToZero = (cache: Cache): string =>
  cache.usesHibernation && cache.hibernationTimeout !== null
    ? `After ${plural('minute', cache.hibernationTimeout, true)} of inactivity`
    : 'No'
