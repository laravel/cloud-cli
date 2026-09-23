import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { fetchCommands } from '../../core/resolve-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { CommandModel, commandStatusLabel } from '../../models/command.js'
import { dateTime } from '../../core/format.js'

export default class CommandList extends CloudCommand {
  static override description = 'List all commands for an environment'

  static override aliases = ['cmd:list']

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = cli('command:list', 'command:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = CommandModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CommandList)
    const { ui, context } = await this.begin('Commands', flags)
    const environment = await resolveEnvironment(context, args.environment)

    // It had no empty case, and no spinner either; every other list has both, and `browse` has
    // nowhere to put the inconsistency.
    await this.browse(ui, (page, code) => fetchCommands(context, environment.id, page, code), {
      label: 'Command',
      fetching: 'Fetching commands...',
      filtersByName: true,
      empty: 'No commands found.',
      id: (command) => command.id,
      columns: {
        headers: ['ID', 'Command', 'Status', 'Exit Code', 'Started'],
        row: (command) => [
          command.code.slice(0, 50),
          commandStatusLabel(command.status),
          command.exitCode === null ? '—' : String(command.exitCode),
          dateTime(command.startedAt) ?? '—',
        ],
      },
      opens: 'command:get',
    })
  }
}
