import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDomain } from '../../core/resolve-domain.js'

export default class DomainDelete extends CloudCommand {
  static override description = 'Delete a domain'

  static override args = {
    domain: Args.string({ description: 'The domain ID' }),
  }

  static override examples = [
    '<%= config.bin %> domain:delete',
    '<%= config.bin %> domain:delete --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete Domain')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const domain = await resolveDomain(context, args.domain)

    await this.destroy(
      ui,
      {
        confirm: `Delete domain \`${domain.name}\`?`,
        spinner: 'Deleting domain...',
        json: 'Domain deleted.',
        done: `Domain \`${domain.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/domains/{domain}', {
          params: { path: { domain: domain.id } },
        })
      },
    )
  }
}
