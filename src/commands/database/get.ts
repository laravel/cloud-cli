import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDatabase } from '../../core/resolve-database.js'
import { DatabaseModel } from '../../models/database.js'
import { timestamp } from '../../core/format.js'

export default class DatabaseGet extends CloudCommand {
  static override description = 'Get database (schema) details'

  static override aliases = ['db:get']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    database: Args.string({ description: 'The database schema ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database:get',
    '<%= config.bin %> database:get my-cluster main --json',
  ]

  static override jsonModel = DatabaseModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Database Details')

    const client = await this.client(ui)

    const database = await resolveDatabase(
      { client, ui, interactive: this.isInteractive },
      args.database,
      { cluster: args.cluster, announce: false },
    )

    this.emitJsonAndExit(database)

    ui.dataList([
      ['Name', database.name],
      ['ID', database.id],
      ['Created At', timestamp(database.createdAt)],
    ])
  }
}
