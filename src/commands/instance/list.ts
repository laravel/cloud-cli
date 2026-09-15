import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { INSTANCE_COLUMNS, fetchInstances } from '../../core/resolve-instance.js'
import { InstanceModel } from '../../models/instance.js'

export default class InstanceList extends CloudCommand {
  static override description = 'List all instances for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> instance:list',
    '<%= config.bin %> instance:list --json --fields=id,name,size',
  ]

  static override jsonModel = InstanceModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Instances')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const environment = await resolveEnvironment(context, args.environment)

    const instances = await ui.spin('Fetching instances...', () =>
      fetchInstances(context, environment.id),
    )

    this.emitJsonAndExit(instances)

    if (instances.length === 0) {
      ui.warning('No instances found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: INSTANCE_COLUMNS.headers,
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Instance' }),
      rows: instances.map((instance) => [instance.id, ...INSTANCE_COLUMNS.row(instance)]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const instance = instances[chosen]

      if (instance !== undefined) {
        await this.config.runCommand('instance:get', [instance.id])
      }
    }
  }
}
