import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'

export default class DatabaseClusterStart extends CloudCommand {
  static override description = 'Start a stopped database cluster'

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli(
    'database-cluster:start',
    'database-cluster:start storefront-db --json',
  )

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterStart)
    const { ui, client, context } = await this.begin('Start Database Cluster', flags)

    const cluster = await resolveDatabaseCluster(context, args.cluster)

    // Re-fetched: the endpoint takes no `include`, and the model reads the cluster's schemas.
    const started = await ui.spin('Starting database cluster...', async () => {
      await client.POST('/databases/clusters/{database}/start', {
        params: { path: { database: cluster.id } },
      })

      return resolveDatabaseCluster({ client, ui, interactive: false }, cluster.id, {
        announce: false,
      })
    })

    this.respond(started)

    ui.success(`Database cluster \`${started.name}\` started.`)

    // The API flags this as `meta.redeploy_required`, which the resource doesn't declare, so the
    // type decides. Environments keep the old hostname until they deploy again.
    if (started.type === 'neon_serverless_postgres') {
      ui.info(
        'A Serverless Postgres cluster gets a new hostname when it starts. Redeploy the environments that connect to it once it is running.',
      )
    }
  }
}
