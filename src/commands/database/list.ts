import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { fetchDatabases } from '../../core/resolve-database.js'
import { DatabaseModel } from '../../models/database.js'
import { dateTime } from '../../core/format.js'

export default class DatabaseList extends CloudCommand {
  static override description = 'List all databases (schemas) in a database cluster'

  static override aliases = ['db:list']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli('database:list', 'database:list --json')

  static override jsonModel = DatabaseModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseList)
    const { ui, context } = await this.begin('Databases', flags)
    const cluster = await resolveDatabaseCluster(context, args.cluster)

    const databases = await ui.spin('Fetching databases...', () =>
      fetchDatabases(context, cluster.id),
    )

    this.emitJsonAndExit(databases)

    if (databases.length === 0) {
      ui.warning('No databases found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Created At'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Database' }),
      rows: databases.map((database) => [
        database.id,
        database.name,
        dateTime(database.createdAt) ?? '—',
      ]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const database = databases[chosen]

      if (database !== undefined) {
        await this.config.runCommand('database:get', [cluster.id, database.id])
      }
    }
  }
}
