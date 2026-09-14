import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveCommand } from '../../core/resolve-command.js'
import { CommandModel, commandStatusLabel } from '../../models/command.js'

export default class CommandGet extends CloudCommand {
  static override description = 'Get command details'

  static override args = {
    commandId: Args.string({ description: 'The command ID' }),
  }

  static override examples = [
    '<%= config.bin %> command:get',
    '<%= config.bin %> command:get comm-… --json',
  ]

  static override jsonModel = CommandModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CommandGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Command Details')

    const client = await this.client(ui)

    const command = await resolveCommand(
      { client, ui, interactive: this.isInteractive },
      args.commandId,
    )

    this.emitJsonAndExit(command)

    ui.dataList([
      ['ID', command.id],
      ['Command', command.command],
      ['Status', commandStatusLabel(command.status)],
      ['Exit Code', command.exitCode === null ? '—' : String(command.exitCode)],
      ['Output', command.output ?? '—'],
      ['Started At', command.startedAt ?? '—'],
      ['Finished At', command.finishedAt ?? '—'],
      ['Created At', command.createdAt ?? '—'],
      ['Updated At', command.updatedAt ?? '—'],
    ])
    ui.outro()
  }
}
