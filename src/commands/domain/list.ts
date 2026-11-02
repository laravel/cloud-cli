import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { DOMAIN_COLUMNS, fetchDomains } from '../../core/resolve-domain.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DomainModel } from '../../models/domain.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { domainStatusValues } from '../../api/schema.js'

export default class DomainList extends CloudCommand {
  static override description = 'List all domains for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = cli('domain:list', 'domain:list --json --fields=id,name')

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    'hostname-status': filterFlag('hostname status', domainStatusValues),
    'ssl-status': filterFlag('SSL status', domainStatusValues),
    'origin-status': filterFlag('origin status', domainStatusValues),
  }

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainList)
    const { ui, context } = await this.begin('Domains', flags)
    const filters = {
      name: filterValue('name', flags.name),
      hostnameStatus: filterValue('hostname-status', flags['hostname-status'], domainStatusValues),
      sslStatus: filterValue('ssl-status', flags['ssl-status'], domainStatusValues),
      originStatus: filterValue('origin-status', flags['origin-status'], domainStatusValues),
    }
    const environment = await resolveEnvironment(context, args.environment)

    const fetchPage = (page: number, name?: string) =>
      fetchDomains(context, environment.id, page, { ...filters, name: name ?? filters.name })

    await this.browse(ui, fetchPage, {
      label: 'Domain',
      fetching: 'Fetching domains...',
      filtersByName: true,
      empty: 'No domains found.',
      id: (domain) => domain.id,
      columns: DOMAIN_COLUMNS,
      opens: 'domain:get',
    })
  }
}
