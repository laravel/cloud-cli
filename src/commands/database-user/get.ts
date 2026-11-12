import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { timestamp } from '../../core/format.js'
import { resolveDatabaseUser } from '../../core/resolve-database-user.js'
import {
  databaseNames,
  databaseUserTypeLabel,
  DatabaseUserModel,
} from '../../models/database-user.js'

export default class DatabaseUserGet extends CloudCommand {
  static override description = 'Get database user details'

  static override aliases = ['db-user:get']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    user: Args.string({ description: 'The database user ID or username' }),
  }

  static override examples = cli(
    'database-user:get',
    'database-user:get my-cluster app_reader --json',
  )

  static override jsonModel = DatabaseUserModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseUserGet)
    const { ui, context } = await this.begin('Database User Details', flags)

    const user = await resolveDatabaseUser(context, args.user, {
      cluster: args.cluster,
      announce: false,
    })

    this.respond(user)

    ui.details([
      { label: 'Username', value: user.username },
      { label: 'ID', value: user.id },
      { label: 'Permission', value: databaseUserTypeLabel(user.type) },
      { label: 'Status', value: user.status },
      { label: 'Databases', value: databaseNames(user.databases) || null },
      { label: 'Created At', value: timestamp(user.createdAt) },
    ])
  }
}
