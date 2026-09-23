import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { plural, recordLines, timestamp } from '../../core/format.js'
import type { Cache } from '../../models/types.js'
import { maskSensitiveKeys } from '../../core/sensitive.js'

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

    this.emitJsonAndExit(cache)

    ui.dataList([
      ['Name', cache.name],
      ['ID', cache.id],
      ['Type', cache.type],
      ['Status', cache.status],
      ['Region', cache.region],
      ['Size', cache.size],
      ['Auto Upgrade', cache.autoUpgradeEnabled ? 'Yes' : 'No'],
      ['Public', cache.isPublic ? 'Yes' : 'No'],
      ['Scale To Zero', scaleToZero(cache)],
      ['Connection', recordLines(maskSensitiveKeys(cache.connection, reveal))],
      ['Created At', timestamp(cache.createdAt)],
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
