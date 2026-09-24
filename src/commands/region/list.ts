import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchRegions } from '../../core/regions.js'

export default class RegionList extends CloudCommand {
  static override description = 'List the regions Laravel Cloud runs in'

  static override examples = cli('region:list', 'region:list --json')

  async run(): Promise<void> {
    const { flags } = await this.parse(RegionList)
    const { ui, context } = await this.begin('Regions', flags)
    const regions = await ui.spin('Fetching regions...', () => fetchRegions(context))

    // `region`, not the picker's `value`: it is what every `--region` flag takes.
    this.emitJsonAndExit(regions.map(({ value, label }) => ({ region: value, label })))

    if (regions.length === 0) {
      ui.warning('No regions found.')

      return
    }

    ui.table({
      headers: ['Region', 'Name'],
      rows: regions.map((region) => [region.value, region.label]),
    })
  }
}
