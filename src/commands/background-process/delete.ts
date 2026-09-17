import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveBackgroundProcess } from '../../core/resolve-background-process.js'

export default class BackgroundProcessDelete extends CloudCommand {
  static override description = 'Delete a background process'

  static override aliases = ['process:delete']

  static override args = {
    process: Args.string({ description: 'The background process ID' }),
  }

  static override examples = cli('background-process:delete', 'background-process:delete --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessDelete)
    const { ui, client, context } = await this.begin('Delete Background Process', flags)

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
