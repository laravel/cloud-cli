import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import {
  BACKGROUND_PROCESS_COLUMNS,
  fetchBackgroundProcesses,
} from '../../core/resolve-background-process.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { BackgroundProcessModel } from '../../models/background-process.js'

export default class BackgroundProcessList extends CloudCommand {
  static override description = 'List all background processes for an instance'

  static override aliases = ['process:list']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = [
    '<%= config.bin %> background-process:list',
    '<%= config.bin %> background-process:list --json',
  ]

  static override jsonModel = BackgroundProcessModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Background Processes')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const instance = await resolveInstance(context, args.instance)

    const processes = await ui.spin('Fetching background processes...', () =>
      fetchBackgroundProcesses(context, instance.id),
    )

    this.emitJsonAndExit(processes)

    if (processes.length === 0) {
      ui.warning('No background processes found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: BACKGROUND_PROCESS_COLUMNS.headers,
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Background process' }),
      rows: processes.map((process) => [process.id, ...BACKGROUND_PROCESS_COLUMNS.row(process)]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const process = processes[chosen]

      if (process !== undefined) {
        await this.config.runCommand('background-process:get', [process.id])
      }
    }
  }
}
