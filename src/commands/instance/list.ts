import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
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

  static override flags = { ...listFlags }

  static override jsonModel = InstanceModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceList)
    const { ui, context } = await this.begin('Instances', flags)
    const environment = await resolveEnvironment(context, args.environment)

    await this.browse(ui, (page, name) => fetchInstances(context, environment.id, page, { name }), {
      label: 'Instance',
      fetching: 'Fetching instances...',
      filtersByName: true,
      empty: 'No instances found.',
      id: (instance) => instance.id,
      columns: INSTANCE_COLUMNS,
      opens: 'instance:get',
    })
  }
}
