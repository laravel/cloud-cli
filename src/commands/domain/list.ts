import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { DOMAIN_COLUMNS, fetchDomains } from '../../core/resolve-domain.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DomainModel } from '../../models/domain.js'

export default class DomainList extends CloudCommand {
  static override description = 'List all domains for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = cli('domain:list', 'domain:list --json --fields=id,name')

  static override jsonModel = DomainModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainList)
    const { ui, context } = await this.begin('Domains', flags)
    const environment = await resolveEnvironment(context, args.environment)

    const domains = await ui.spin('Fetching domains...', () =>
      fetchDomains(context, environment.id),
    )

    await this.browse(ui, domains, {
      label: 'Domain',
      empty: 'No domains found.',
      id: (domain) => domain.id,
      columns: DOMAIN_COLUMNS,
      opens: 'domain:get',
    })
  }
}
