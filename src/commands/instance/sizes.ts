import { CloudCommand } from '../../core/cloud-command.js'
import { fetchInstanceSizeCategories } from '../../core/instance-sizes.js'

export default class InstanceSizes extends CloudCommand {
  static override description = 'List available instance sizes'

  static override examples = ['<%= config.bin %> instance:sizes']

  async run(): Promise<void> {
    const { flags } = await this.parse(InstanceSizes)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Instance Sizes')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    // The JSON keeps the API's groups; the table wants one list.
    const sizes = await ui.spin('Fetching instance sizes...', () =>
      fetchInstanceSizeCategories(context),
    )

    this.emitJsonAndExit(sizes)

    const all = Object.values(sizes.categories).flat()

    if (all.length === 0) {
      ui.warning('No instance sizes found.')
      ui.outro()

      this.exit(1)
    }

    await ui.dataTable({
      headers: ['Name', 'Label', 'CPU Type', 'Compute Class', 'CPU Count', 'Memory (MiB)'],
      rows: all.map((size) => [
        size.name,
        size.label,
        size.cpuType,
        size.computeClass,
        String(size.cpuCount),
        String(size.memoryMib),
      ]),
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Size' }),
    })

    ui.outro()
  }
}
