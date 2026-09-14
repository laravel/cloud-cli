import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchCommands } from '../../core/resolve-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { CommandModel, commandStatusLabel } from '../../models/command.js'

export default class CommandList extends CloudCommand {
  static override description = 'List all commands for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = [
    '<%= config.bin %> command:list',
    '<%= config.bin %> command:list --json',
  ]

  static override jsonModel = CommandModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CommandList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Commands')

    const client = await this.client(ui)
    const context = { client, ui, interactive: this.isInteractive }
    const environment = await resolveEnvironment(context, args.environment)

    const commands = await ui.spin('Fetching commands...', () =>
      fetchCommands(context, environment.id),
    )

    this.emitJsonAndExit(commands)

    if (commands.length === 0) {
      ui.warning('No commands found.')
      ui.outro()

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Command', 'Status', 'Exit Code', 'Started'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Command' }),
      rows: commands.map((command) => [
        command.id,
        command.command.slice(0, 50),
        commandStatusLabel(command.status),
        command.exitCode === null ? '—' : String(command.exitCode),
        command.startedAt ?? '—',
      ]),
    })

    ui.outro()

    if (chosen !== null) {
      const command = commands[chosen]

      if (command !== undefined) {
        await this.config.runCommand('command:get', [command.id])
      }
    }
  }
}
