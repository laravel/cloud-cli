import { CloudCommand } from '../../core/cloud-command.js'
import { announceOrganization } from '../../core/resolvers.js'
import { DedicatedClusterModel } from '../../models/dedicated-cluster.js'
import type { DedicatedCluster } from '../../models/types.js'

export default class DedicatedClusterList extends CloudCommand {
  static override description = 'List dedicated clusters'

  static override examples = [
    '<%= config.bin %> dedicated-cluster:list',
    '<%= config.bin %> dedicated-cluster:list --json',
  ]

  static override jsonModel = DedicatedClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(DedicatedClusterList)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Dedicated Clusters')

    const context = { client, ui, interactive: this.isInteractive }

    await announceOrganization(context)

    const clusters = await ui.spin(
      'Fetching dedicated clusters...',
      async (): Promise<DedicatedCluster[]> => {
        const { data } = await client.GET('/dedicated-clusters')

        return (data?.data ?? []).map((resource) => DedicatedClusterModel.fromResource(resource))
      },
    )

    this.emitJsonAndExit(clusters)

    if (clusters.length === 0) {
      ui.warning('No dedicated clusters found.')
      ui.outro()

      return
    }

    await ui.dataTable({
      headers: ['ID', 'Name', 'Region', 'Status'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Dedicated cluster' }),
      rows: clusters.map((cluster) => [cluster.id, cluster.name, cluster.region, cluster.status]),
    })

    ui.outro()
  }
}
