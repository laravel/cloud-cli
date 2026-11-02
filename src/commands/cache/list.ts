import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { CACHE_COLUMNS, fetchCaches } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { announceOrganization } from '../../core/resolvers.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { cacheStatusValues, cacheTypeValues } from '../../api/schema.js'

export default class CacheList extends CloudCommand {
  static override description = 'List all caches'

  static override examples = cli(
    'cache:list',
    'cache:list --json --fields=id,name,region',
    'cache:list --type=laravel_valkey --status=available',
  )

  static override flags = {
    ...listFlags,
    type: filterFlag('type', cacheTypeValues),
    region: filterFlag('region'),
    status: filterFlag('status', cacheStatusValues),
  }

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheList)
    const filters = {
      type: filterValue('type', flags.type, cacheTypeValues),
      region: filterValue('region', flags.region),
      status: filterValue('status', flags.status, cacheStatusValues),
    }

    const { ui, context } = await this.begin('Caches', flags)

    await announceOrganization(context)

    await this.browse(ui, (page) => fetchCaches(context, page, filters), {
      label: 'Cache',
      fetching: 'Fetching caches...',
      empty: 'No caches found.',
      id: (cache) => cache.id,
      columns: CACHE_COLUMNS,
      opens: 'cache:get',
    })
  }
}
