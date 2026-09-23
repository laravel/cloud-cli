import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { CACHE_COLUMNS, fetchCaches } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { announceOrganization } from '../../core/resolvers.js'

export default class CacheList extends CloudCommand {
  static override description = 'List all caches'

  static override examples = cli('cache:list', 'cache:list --json --fields=id,name,region')

  static override flags = { ...listFlags }

  static override jsonModel = CacheModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheList)
    const { ui, context } = await this.begin('Caches', flags)

    await announceOrganization(context)

    await this.browse(ui, (page) => fetchCaches(context, page), {
      label: 'Cache',
      fetching: 'Fetching caches...',
      empty: 'No caches found.',
      id: (cache) => cache.id,
      columns: CACHE_COLUMNS,
      opens: 'cache:get',
    })
  }
}
