import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDomain } from '../../core/resolve-domain.js'
import { DomainModel, domainStatus, isPrimaryDomain } from '../../models/domain.js'
import { timestamp } from '../../core/format.js'

export default class DomainGet extends CloudCommand {
  static override description = 'Get domain details'

  static override args = {
    domain: Args.string({ description: 'The domain ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> domain:get',
    '<%= config.bin %> domain:get example.com --json',
  ]

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Domain Details')

    const client = await this.client(ui)

    const domain = await resolveDomain(
      { client, ui, interactive: this.isInteractive },
      args.domain,
      { announce: false },
    )

    this.emitJsonAndExit(domain)

    ui.dataList([
      ['Name', domain.name],
      ['ID', domain.id],
      ['Type', domain.type],
      ['Status', domainStatus(domain)],
      ['Primary', isPrimaryDomain(domain) ? 'Yes' : 'No'],
      ['Verification', domainStatus(domain)],
      ['Created At', timestamp(domain.createdAt)],
      ['Last Verified At', timestamp(domain.lastVerifiedAt)],
    ])
  }
}
