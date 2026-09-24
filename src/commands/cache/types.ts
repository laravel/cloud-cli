import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchCacheTypes } from '../../core/cache-types.js'

/**
 * A blank line at the end of every cell but the last one's. The table draws no row separators, so
 * a stacked cell would otherwise run straight into the next row's.
 */
const stack = (values: readonly string[], isLast: boolean): string =>
  [...values, ...(isLast ? [] : [''])].join('\n')

export default class CacheTypes extends CloudCommand {
  static override description = 'List available cache types'

  static override examples = cli('cache:types')

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheTypes)
    const { ui, context } = await this.begin('Cache Types', flags)
    const types = await ui.spin('Fetching cache types...', () => fetchCacheTypes(context))

    this.emitJsonAndExit(types)

    if (types.length === 0) {
      ui.warning('No cache types found.')

      return
    }

    ui.table({
      // Values, not labels: this is where `--type` and `--size` send people to look them up.
      headers: ['Type', 'Name', 'Auto Upgrade', 'Regions', 'Sizes'],
      rows: types.map((type, index) => {
        const isLast = index === types.length - 1

        return [
          type.type,
          type.label,
          type.supportsAutoUpgrade ? 'Yes' : 'No',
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
