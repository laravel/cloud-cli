import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { INSTANCE_COLUMNS, fetchInstances } from '../../core/resolve-instance.js'
import { InstanceModel } from '../../models/instance.js'

export default class InstanceList extends CloudCommand {
  static override description = 'List all instances for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli('instance:list', 'instance:list --json --fields=id,name,size')

  static override jsonModel = InstanceModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceList)
    const { ui, context } = await this.begin('Instances', flags)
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
