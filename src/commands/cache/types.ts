import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { fetchCacheTypes } from '../../core/cache-types.js'
import type { CacheType } from '../../models/types.js'

/**
 * A blank line at the end of every cell but the last one's. The table draws no row separators, so
 * a stacked cell would otherwise run straight into the next row's.
 */
const stack = (values: readonly string[], isLast: boolean): string =>
  [...values, ...(isLast ? [] : [''])].join('\n')

/** Some sizes of a type that can sleep cannot, so a partial yes names the ones that can. */
function scaleToZero(type: CacheType): string {
  if (!type.supportsHibernation) {
    return 'No'
  }

  const sleeping = type.sizes.filter((size) => size.supportsHibernation)

  return sleeping.length === type.sizes.length
    ? 'Yes'
    : sleeping.map((size) => size.value).join('\n') || 'No'
}

export default class CacheTypes extends CloudCommand {
  static override description = 'List available cache types'

  static override examples = cli('cache:types')

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheTypes)
    const { ui, context } = await this.begin('Cache Types', flags)
    const types = await ui.spin('Fetching cache types...', () => fetchCacheTypes(context))

    this.respond(types)

    if (types.length === 0) {
      ui.warning('No cache types found.')

      return
    }

    ui.table({
      // Values, not labels: this is where `--type` and `--size` send people to look them up.
      headers: [
        'Type',
        'Name',
        'Auto Upgrade',
        'Eviction Policy',
        'Scale To Zero',
        'Regions',
        'Sizes',
      ],
      rows: types.map((type, index) => {
        const isLast = index === types.length - 1

        return [
          type.type,
          type.label,
          type.supportsAutoUpgrade ? 'Yes' : 'No',
          type.supportsEvictionPolicy ? 'Yes' : 'No',
          scaleToZero(type),
          stack(type.regions, isLast),
          stack(
            type.sizes.map((size) => size.value),
            isLast,
          ),
        ]
      }),
    })
  }
}
