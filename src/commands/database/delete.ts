import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDatabase } from '../../core/resolve-database.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'

export default class DatabaseDelete extends CloudCommand {
  static override description = 'Delete a database (schema) from a database cluster'

  static override aliases = ['db:delete']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    database: Args.string({ description: 'The database (schema) ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database:delete',
    '<%= config.bin %> database:delete my-cluster main --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Deleting Database')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const database = await resolveDatabase(context, args.database, { cluster })

    await this.destroy(
      ui,
      {
        confirm: `Delete database '${database.name}' and detach from associated environments?`,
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
