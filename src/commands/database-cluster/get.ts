import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'

export default class DatabaseClusterGet extends CloudCommand {
  static override description = 'Get database cluster details'

  static override aliases = ['db-cluster:get']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database-cluster:get',
    '<%= config.bin %> database-cluster:get my-cluster --json',
  ]

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Database Cluster Details')

    const client = await this.client(ui)

    const cluster = await resolveDatabaseCluster(
      { client, ui, interactive: this.isInteractive },
      args.cluster,
      { announce: false },
    )

    this.emitJsonAndExit(cluster)

    ui.dataList([
      ['Name', cluster.name],
      ['ID', cluster.id],
      ['Type', cluster.type],
      ['Status', cluster.status],
      ['Region', cluster.region],
      ['Schemas', cluster.schemas.map((schema) => schema.name)],
    ])
  }
}
