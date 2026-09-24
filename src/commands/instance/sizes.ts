import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchInstanceSizeCategories } from '../../core/instance-sizes.js'

export default class InstanceSizes extends CloudCommand {
  static override description = 'List available instance sizes'

  static override examples = cli('instance:sizes')

  async run(): Promise<void> {
    const { flags } = await this.parse(InstanceSizes)
    const { ui, context } = await this.begin('Instance Sizes', flags)

    // The JSON keeps the API's groups; the table wants one list.
    const sizes = await ui.spin('Fetching instance sizes...', () =>
      fetchInstanceSizeCategories(context),
    )

    this.emitJsonAndExit(sizes)

    const all = Object.values(sizes.categories).flat()

    if (all.length === 0) {
      ui.warning('No instance sizes found.')

      this.exit(1)
    }

    // The group is part of the answer: a size from the wrong one is refused on create with "The
    // size value is invalid." and nothing more.
    const rows = [
      ...sizes.categories.general.map((size) => ({ size, group: 'General' })),
      ...sizes.categories.managed_queue.map((size) => ({ size, group: 'Managed queue' })),
    ]

    await ui.dataTable({
      headers: ['Name', 'Group', 'Label', 'CPU Type', 'Compute Class', 'CPU Count', 'Memory (MiB)'],
      rows: rows.map(({ size, group }) => [
        size.name,
        group,
        size.label,
        size.cpuType,
        size.computeClass,
        String(size.cpuCount),
        String(size.memoryMib),
      ]),
      describe: (row) => ({ value: row[2] ?? '', info: row[0], title: 'Size' }),
    })
  }
}
