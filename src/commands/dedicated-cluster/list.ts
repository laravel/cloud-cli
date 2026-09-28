import { CloudCommand } from '../../core/cloud-command.js'
import type { Page } from '@laravel/nib/contract'
import { pageQuery, toPage } from '../../api/pages.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { announceOrganization } from '../../core/resolvers.js'
import { DedicatedClusterModel } from '../../models/dedicated-cluster.js'
import type { DedicatedCluster } from '../../models/types.js'

export default class DedicatedClusterList extends CloudCommand {
  static override description = 'List dedicated clusters'

  static override examples = cli('dedicated-cluster:list', 'dedicated-cluster:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = DedicatedClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(DedicatedClusterList)
    const { ui, client, context } = await this.begin('Dedicated Clusters', flags)

    await announceOrganization(context)

    const fetchPage = async (page: number): Promise<Page<DedicatedCluster>> => {
      const { data } = await client.GET('/dedicated-clusters', {
        params: { query: pageQuery(page) },
      })

      return toPage(data, (resource) => DedicatedClusterModel.fromResource(resource))
    }

    await this.browse(ui, fetchPage, {
      label: 'Dedicated cluster',
      fetching: 'Fetching dedicated clusters...',
      empty: 'No dedicated clusters found.',
      id: (cluster) => cluster.id,
      columns: {
        headers: ['ID', 'Name', 'Region', 'Status'],
        row: (cluster) => [cluster.name, cluster.region, cluster.status],
      },
    })
  }
}
