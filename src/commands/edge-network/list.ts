import { zoneStatusValues } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { fetchEdgeNetworks } from '../../core/resolve-edge-network.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { announceOrganization } from '../../core/resolvers.js'
import { EdgeNetworkModel } from '../../models/edge-network.js'

export default class EdgeNetworkList extends CloudCommand {
  static override description =
    'List the edge networks available to the organization, including the shared one'

  static override examples = cli('edge-network:list', 'edge-network:list --json')

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    domain: filterFlag('domain'),
    status: filterFlag('status', zoneStatusValues),
  }

  static override jsonModel = EdgeNetworkModel

  async run(): Promise<void> {
    const { flags } = await this.parse(EdgeNetworkList)
    const { ui, context } = await this.begin('Edge Networks', flags)

    const filters = {
      name: filterValue('name', flags.name),
      domain: filterValue('domain', flags.domain),
      status: filterValue('status', flags.status, zoneStatusValues),
    }

    await announceOrganization(context)

    await this.browse(ui, (page) => fetchEdgeNetworks(context, filters, page), {
      label: 'Edge network',
      fetching: 'Fetching edge networks...',
      empty: 'No edge networks found.',
      id: (network) => network.id,
      columns: {
        headers: ['ID', 'Name', 'Domain', 'Tenancy', 'Status'],
        row: (network) => [
          network.id,
          network.name,
          network.domain,
          network.tenancyType,
          network.status,
        ],
      },
    })
  }
}
