import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveDomain } from '../../core/resolve-domain.js'

export default class DomainDelete extends CloudCommand {
  static override description = 'Delete a domain'

  static override args = {
    domain: Args.string({ description: 'The domain ID' }),
  }

  static override examples = cli('domain:delete', 'domain:delete --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainDelete)
    const { ui, client, context } = await this.begin('Delete Domain', flags)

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
