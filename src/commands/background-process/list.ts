import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchBackgroundProcesses } from '../../core/resolve-background-process.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { BackgroundProcessModel } from '../../models/background-process.js'
import { truncate } from '../../ui/truncate.js'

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

    const client = await this.client(ui)

    ui.intro('Background Processes')

    const context = { client, ui, interactive: this.isInteractive }
    const instance = await resolveInstance(context, args.instance)

    const processes = await ui.spin('Fetching background processes...', () =>
      fetchBackgroundProcesses(context, instance.id),
    )

    this.emitJsonAndExit(processes)

    if (processes.length === 0) {
      ui.warning('No background processes found.')
      ui.outro()

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Command', 'Type', 'Processes'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Background process' }),
      rows: processes.map((process) => [
        process.id,
        truncate(process.command, 25),
        process.type,
        String(process.processes),
      ]),
    })

    ui.outro()

    if (chosen !== null) {
      const process = processes[chosen]

      if (process !== undefined) {
        await this.config.runCommand('background-process:get', [process.id])
      }
    }
  }
}
