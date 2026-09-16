import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { timestamp } from '../../core/format.js'

export default class CacheGet extends CloudCommand {
  static override description = 'Get cache details'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> cache:get',
    '<%= config.bin %> cache:get my-cache --json',
  ]

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Cache Details')

    const client = await this.client(ui)

    const cache = await resolveCache({ client, ui, interactive: this.isInteractive }, args.cache, {
      announce: false,
    })

    this.emitJsonAndExit(cache)

    ui.dataList([
      ['Name', cache.name],
      ['ID', cache.id],
      ['Type', cache.type],
      ['Status', cache.status],
      ['Region', cache.region],
      ['Size', cache.size],
      ['Auto upgrade', cache.autoUpgradeEnabled ? 'Yes' : 'No'],
      ['Public', cache.isPublic ? 'Yes' : 'No'],
      ['Created At', timestamp(cache.createdAt)],
    ])
  }
}
