import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveDomain } from '../../core/resolve-domain.js'
import { dnsRecordLines, DomainModel, isPrimaryDomain } from '../../models/domain.js'
import { timestamp } from '../../core/format.js'

export default class DomainGet extends CloudCommand {
  static override description = 'Get domain details'

  static override args = {
    domain: Args.string({ description: 'The domain ID or name' }),
  }

  static override examples = cli('domain:get', 'domain:get example.com --json')

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainGet)
    const { ui, context } = await this.begin('Domain Details', flags)

    const domain = await resolveDomain(context, args.domain, { announce: false })

    this.emitJsonAndExit(domain)

    ui.dataList([
      ['Name', domain.name],
      ['ID', domain.id],
      ['Type', domain.type],
      ['Status', domain.hostnameStatus],
      ['SSL', domain.sslStatus],
      ['Origin', domain.originStatus],
      ['Stage', domain.stage],
      ['Primary', isPrimaryDomain(domain) ? 'Yes' : 'No'],
      ['Redirect', domain.redirect],
      ['DNS Records', dnsRecordLines(domain)],
      ['Created At', timestamp(domain.createdAt)],
      ['Last Verified At', timestamp(domain.lastVerifiedAt)],
    ])
  }
}
