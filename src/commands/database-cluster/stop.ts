import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'

export default class DatabaseClusterStop extends CloudCommand {
  static override description =
    'Stop a database cluster, keeping its data but cutting off the environments that connect to it'

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli(
    'database-cluster:stop',
    'database-cluster:stop storefront-db --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterStop)
    const { ui, client, context } = await this.begin('Stop Database Cluster', flags)

    const cluster = await resolveDatabaseCluster(context, args.cluster)

    // Destructive rather than a plain confirm: the data is kept, but every environment using the
    // cluster loses its database until someone starts it again.
    await this.confirmDestructive(ui, `Stop database cluster \`${cluster.name}\`?`)

    // Re-fetched: the endpoint takes no `include`, and the model reads the cluster's schemas.
    const stopped = await ui.spin('Stopping database cluster...', async () => {
      await client.POST('/databases/clusters/{database}/stop', {
        params: { path: { database: cluster.id } },
      })

      return resolveDatabaseCluster({ client, ui, interactive: false }, cluster.id, {
        announce: false,
      })
    })

    this.respond(stopped)

    ui.success(`Database cluster \`${stopped.name}\` stopped.`)
  }
}
