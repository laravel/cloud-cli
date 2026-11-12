import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveCommand } from '../../core/resolve-command.js'
import { CommandModel, commandStatusLabel, truncatedOutputWarning } from '../../models/command.js'
import { timestamp } from '../../core/format.js'

export default class CommandGet extends CloudCommand {
  static override description = 'Get command details'

  static override aliases = ['cmd:get']

  static override args = {
    commandId: Args.string({ description: 'The command ID' }),
  }

  static override examples = cli('command:get', 'command:get comm-… --json')

  static override flags = {
    'copy-output': Flags.boolean({ description: 'Copy the output to the clipboard' }),
  }

  static override jsonModel = CommandModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CommandGet)
    const { ui, context } = await this.begin('Command Details', flags)

    const command = await resolveCommand(context, args.commandId, { announce: false })

    this.respond(command)

    ui.details([
      { label: 'Command', value: command.code },
      { label: 'ID', value: command.id },
      { label: 'Status', value: commandStatusLabel(command.status) },
      { label: 'Exit Code', value: command.exitCode === null ? '—' : String(command.exitCode) },
      { label: 'Failure Reason', value: command.failureReason },
      { label: 'Output', value: command.output ?? '—' },
      { label: 'Started At', value: timestamp(command.startedAt) },
      { label: 'Finished At', value: timestamp(command.finishedAt) },
      { label: 'Created At', value: timestamp(command.createdAt) },
    ])

    const truncated = truncatedOutputWarning(command)

    if (truncated !== null) {
      ui.warning(truncated)
    }

    if (flags['copy-output'] === true) {
      // Lazily imported: it shells out through execa, which a JSON run should not pay to load.
      const { copyToClipboard } = await import('../../core/clipboard.js')

      if (await copyToClipboard(command.output ?? '')) {
        ui.success('Output copied to clipboard.')
      }
    }
  }
}
