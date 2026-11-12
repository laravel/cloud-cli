import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { resolveDatabaseUser } from '../../core/resolve-database-user.js'

export default class DatabaseUserDelete extends CloudCommand {
  static override description = 'Delete a database user'

  static override aliases = ['db-user:delete']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    user: Args.string({ description: 'The database user ID or username' }),
  }

  static override examples = cli(
    'database-user:delete',
    'database-user:delete my-cluster app_reader --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseUserDelete)
    const { ui, client, context } = await this.begin('Delete Database User', flags)

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const user = await resolveDatabaseUser(context, args.user, { cluster, editable: true })

    await this.destroy(
      ui,
      {
        confirm: `Delete database user \`${user.username}\`? Anything connecting as it will lose access.`,
        spinner: 'Deleting database user...',
        json: 'Database user deleted.',
        done: `Database user \`${user.username}\` deleted.`,
      },
      async () => {
        await client.DELETE('/databases/clusters/{database}/users/{databaseUser}', {
          params: { path: { database: cluster.id, databaseUser: user.id } },
        })
      },
    )
  }
}
