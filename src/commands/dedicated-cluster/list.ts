import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { announceOrganization } from '../../core/resolvers.js'
import { DedicatedClusterModel } from '../../models/dedicated-cluster.js'
import type { DedicatedCluster } from '../../models/types.js'

export default class DedicatedClusterList extends CloudCommand {
  static override description = 'List dedicated clusters'

  static override examples = cli('dedicated-cluster:list', 'dedicated-cluster:list --json')

  static override jsonModel = DedicatedClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(DedicatedClusterList)
    const { ui, client, context } = await this.begin('Dedicated Clusters', flags)

    await announceOrganization(context)

    const clusters = await ui.spin(
      'Fetching dedicated clusters...',
      async (): Promise<DedicatedCluster[]> => {
        const { data } = await client.GET('/dedicated-clusters')

        return (data?.data ?? []).map((resource) => DedicatedClusterModel.fromResource(resource))
      },
    )

    await this.browse(ui, clusters, {
      label: 'Dedicated cluster',
      empty: 'No dedicated clusters found.',
      id: (cluster) => cluster.id,
      columns: {
        headers: ['ID', 'Name', 'Region', 'Status'],
        row: (cluster) => [cluster.name, cluster.region, cluster.status],
      },
    })
  }
}
