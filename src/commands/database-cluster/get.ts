import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'
import { recordLines } from '../../core/format.js'
import { maskSensitiveKeys } from '../../core/sensitive.js'

export default class DatabaseClusterGet extends CloudCommand {
  static override description = 'Get database cluster details'

  static override aliases = ['db-cluster:get']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli('database-cluster:get', 'database-cluster:get my-cluster --json')

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterGet)
    const { ui, context } = await this.begin('Database Cluster Details', flags)

    const cluster = await resolveDatabaseCluster(context, args.cluster, { announce: false })
    const reveal = flags['show-sensitive'] === true

    this.emitJsonAndExit(cluster)

    ui.dataList([
      ['Name', cluster.name],
      ['ID', cluster.id],
      ['Type', cluster.type],
      ['Status', cluster.status],
      ['Region', cluster.region],
      ['Schemas', cluster.schemas.map((schema) => schema.name)],
      ['Connection', recordLines(maskSensitiveKeys(cluster.connection, reveal))],
    ])
  }
}
