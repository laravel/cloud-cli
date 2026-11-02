import { CloudCommand } from '../../core/cloud-command.js'
import { byVersion, fetchDatabaseTypes } from '../../core/database-types.js'
import { cli } from '@laravel/baton/oclif'

/** A blank line after every stacked cell but the last row's, since the table draws no separators. */
const stack = (values: readonly string[], isLast: boolean): string =>
  [...values, ...(isLast ? [] : [''])].join('\n')

export default class DatabaseClusterTypes extends CloudCommand {
  static override description = 'List the database types a cluster can be created with'

  static override aliases = ['db-cluster:types', 'database:types']

  static override examples = cli('database-cluster:types', 'database-cluster:types --json')

  async run(): Promise<void> {
    const { flags } = await this.parse(DatabaseClusterTypes)
    const { ui, context } = await this.begin('Database Types', flags)
    const types = await ui.spin('Fetching database types...', () => fetchDatabaseTypes(context))

    // Everything the API sent, retired types included: `versions: []` is how it says so, and a
    // script reading this is better off seeing that than guessing why a type went missing.
    this.respond(types)

    // A retired type has no version to create, so a person is only shown what they can pick.
    const creatable = types.filter((type) => type.versions.length > 0)

    if (creatable.length === 0) {
      ui.warning('No database types found.')

      return
    }

    ui.table({
      headers: ['Type', 'Name', 'Versions', 'Regions'],
      rows: creatable.map((type, index) => {
        const isLast = index === creatable.length - 1

        return [
          type.type,
          type.label,
          stack([...type.versions].sort(byVersion).reverse(), isLast),
          stack(type.regions, isLast),
        ]
      }),
    })
  }
}
