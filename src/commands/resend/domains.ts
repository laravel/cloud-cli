import { Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { announceOrganization } from '../../core/resolvers.js'
import {
  fetchResendDomains,
  RESEND_DOMAIN_COLUMNS,
  whenResendIsAvailable,
} from '../../core/resend.js'
import { ResendDomainModel } from '../../models/resend-domain.js'
import { resendDomainStatusValues } from '../../api/schema.js'

export default class ResendDomains extends CloudCommand {
  static override description = 'List Resend sending domains'

  static override examples = cli('resend:domains', 'resend:domains --status=verified --json')

  static override flags = {
    ...listFlags,
    name: Flags.string({ description: 'Filter by domain name' }),
    status: Flags.string({
      description: `Filter by status (${resendDomainStatusValues.join(', ')})`,
    }),
  }

  static override jsonModel = ResendDomainModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ResendDomains)
    const { ui, context } = await this.begin('Resend Domains', flags)

    // Sending domains belong to the organization, not an application.
    await announceOrganization(context)

    await whenResendIsAvailable(() =>
      this.browse(
        ui,
        (page, name) =>
          fetchResendDomains(context, { name: name ?? flags.name, status: flags.status }, page),
        {
          label: 'Sending domain',
          fetching: 'Fetching sending domains...',
          empty: 'No sending domains found.',
          id: (domain) => domain.id,
          columns: RESEND_DOMAIN_COLUMNS,
          filtersByName: true,
        },
      ),
    )
  }
}
