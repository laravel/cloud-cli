import { CloudCommand } from '../../core/cloud-command.js'
import { pageQuery, toPage, type Page } from '../../api/pages.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { announceOrganization } from '../../core/resolvers.js'
import { EdgeNetworkModel } from '../../models/edge-network.js'
import type { EdgeNetwork } from '../../models/types.js'

export default class EdgeNetworkList extends CloudCommand {
  static override description = 'List the edge networks available to the organization'

  static override examples = cli('edge-network:list', 'edge-network:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = EdgeNetworkModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(EdgeNetworkList)
    const { ui, client, context } = await this.begin('Edge Networks', flags)

    await announceOrganization(context)

    const fetchPage = async (page: number): Promise<Page<EdgeNetwork>> => {
      const { data } = await client.GET('/edge-networks', {
        params: { query: pageQuery(page) },
      })

      return toPage(data, (resource) => EdgeNetworkModel.fromResource(resource))
    }

    await this.browse(ui, fetchPage, {
      label: 'Edge network',
      fetching: 'Fetching edge networks...',
      empty: 'No edge networks found.',
      id: (network) => network.id,
      columns: {
        headers: ['ID', 'Name', 'Domain', 'Tenancy', 'Status'],
        row: (network) => [network.name, network.domain, network.tenancyType, network.status],
      },
    })
  }
}
