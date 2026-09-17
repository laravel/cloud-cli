import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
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

  static override examples = cli('background-process:list', 'background-process:list --json')

  static override jsonModel = BackgroundProcessModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessList)
    const { ui, context } = await this.begin('Background Processes', flags)
    const instance = await resolveInstance(context, args.instance)

    const processes = await ui.spin('Fetching background processes...', () =>
      fetchBackgroundProcesses(context, instance.id),
    )

    await this.browse(ui, processes, {
      label: 'Background process',
      empty: 'No background processes found.',
      id: (process) => process.id,
      columns: BACKGROUND_PROCESS_COLUMNS,
      opens: 'background-process:get',
    })
  }
}
