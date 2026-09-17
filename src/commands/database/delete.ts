import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveDatabase } from '../../core/resolve-database.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'

export default class DatabaseDelete extends CloudCommand {
  static override description = 'Delete a database (schema) from a database cluster'

  static override aliases = ['db:delete']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    database: Args.string({ description: 'The database (schema) ID or name' }),
  }

  static override examples = cli('database:delete', 'database:delete my-cluster main --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseDelete)
    const { ui, client, context } = await this.begin('Delete Database', flags)

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const database = await resolveDatabase(context, args.database, { cluster })

    await this.destroy(
      ui,
      {
        confirm: `Delete database \`${database.name}\` and detach from associated environments?`,
        spinner: 'Deleting database...',
        json: 'Database deleted.',
        done: `Database \`${database.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/databases/clusters/{database}/databases/{schema}', {
          params: { path: { database: cluster.id, schema: database.id } },
        })
      },
    )
  }
}
