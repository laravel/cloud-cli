import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveBackgroundProcess } from '../../core/resolve-background-process.js'

export default class BackgroundProcessDelete extends CloudCommand {
  static override description = 'Delete a background process'

  static override aliases = ['process:delete']

  static override args = {
    process: Args.string({ description: 'The background process ID' }),
  }

  static override examples = [
    '<%= config.bin %> background-process:delete',
    '<%= config.bin %> background-process:delete --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete Background Process')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const process = await resolveBackgroundProcess(context, args.process)

    await this.destroy(
      ui,
      {
        confirm: `Delete background process \`${process.command}\`?`,
        spinner: 'Deleting background process...',
        json: 'Background process deleted.',
        done: `Background process \`${process.command}\` deleted.`,
      },
      async () => {
        await client.DELETE('/background-processes/{backgroundProcess}', {
          params: { path: { backgroundProcess: process.id } },
        })
      },
    )
  }
}
