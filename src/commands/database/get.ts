import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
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

  static override examples = cli('database:get', 'database:get my-cluster main --json')

  static override jsonModel = DatabaseModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseGet)
    const { ui, context } = await this.begin('Database Details', flags)

    const database = await resolveDatabase(context, args.database, {
      cluster: args.cluster,
      announce: false,
    })

    this.respond(database)

    ui.details([
      { label: 'Name', value: database.name },
      { label: 'ID', value: database.id },
      { label: 'Status', value: database.status },
      { label: 'Created At', value: timestamp(database.createdAt) },
    ])
  }
}
