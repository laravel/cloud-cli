import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DATABASE_USER_COLUMNS, fetchDatabaseUsers } from '../../core/resolve-database-user.js'
import { DatabaseUserModel } from '../../models/database-user.js'

export default class DatabaseUserList extends CloudCommand {
  static override description = 'List the users of a database cluster'

  static override aliases = ['db-user:list']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli('database-user:list', 'database-user:list my-cluster --json')

  static override flags = { ...listFlags }

  static override jsonModel = DatabaseUserModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseUserList)
    const { ui, context } = await this.begin('Database Users', flags)
    const cluster = await resolveDatabaseCluster(context, args.cluster)

    await this.browse(ui, (page) => fetchDatabaseUsers(context, cluster.id, page), {
      label: 'Database user',
      fetching: 'Fetching database users...',
      empty: 'No database users found.',
      id: (user) => user.id,
      columns: DATABASE_USER_COLUMNS,
      opens: 'database-user:get',
      scope: [cluster.id],
    })
  }
}
