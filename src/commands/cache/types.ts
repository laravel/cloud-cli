import { CloudCommand } from '../../core/cloud-command.js'
import { fetchCacheTypes } from '../../core/cache-types.js'

/**
 * A blank line at the end of every cell but the last one's. The table draws no row separators, so
 * a stacked cell would otherwise run straight into the next row's.
 */
const stack = (values: readonly string[], isLast: boolean): string =>
  [...values, ...(isLast ? [] : [''])].join('\n')

export default class CacheTypes extends CloudCommand {
  static override description = 'List available cache types'

  static override examples = ['<%= config.bin %> cache:types']

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheTypes)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Cache Types')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const types = await ui.spin('Fetching cache types...', () => fetchCacheTypes(context))

    this.emitJsonAndExit(types)

    if (types.length === 0) {
      ui.warning('No cache types found.')
      ui.outro()

      return
    }

    ui.table({
      headers: ['Type', 'Auto Upgrade', 'Regions', 'Sizes'],
      rows: types.map((type, index) => {
        const isLast = index === types.length - 1

        return [
          type.label,
          type.supportsAutoUpgrade ? 'Yes' : 'No',
          stack(type.regions, isLast),
          stack(
            type.sizes.map((size) => size.label),
            isLast,
          ),
        ]
      }),
    })

    ui.outro()
  }
}
