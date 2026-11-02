import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveDomain } from '../../core/resolve-domain.js'
import {
  actionRequiredLabel,
  dnsRecordLines,
  DomainModel,
  isPrimaryDomain,
} from '../../models/domain.js'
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

    this.respond(domain)

    ui.details([
      { label: 'Name', value: domain.name },
      { label: 'ID', value: domain.id },
      { label: 'Type', value: domain.type },
      { label: 'Status', value: domain.hostnameStatus },
      { label: 'SSL', value: domain.sslStatus },
      { label: 'Origin', value: domain.originStatus },
      { label: 'Stage', value: domain.stage },
      { label: 'Primary', value: isPrimaryDomain(domain) ? 'Yes' : 'No' },
      { label: 'Redirect', value: domain.redirect },
      { label: 'Wildcard', value: domain.wildcardEnabled ? 'Yes' : 'No' },
      { label: 'Cloudflare Strategy', value: domain.cloudflareStrategy },
      { label: 'Action Required', value: actionRequiredLabel(domain.actionRequired) },
      { label: 'DNS Records', value: dnsRecordLines(domain) },
      { label: 'Created At', value: timestamp(domain.createdAt) },
      { label: 'Last Verified At', value: timestamp(domain.lastVerifiedAt) },
    ])
  }
}
