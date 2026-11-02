import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { instanceScalingTypeValues, instanceTypeValues } from '../../api/schema.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { INSTANCE_COLUMNS, fetchInstances } from '../../core/resolve-instance.js'
import { InstanceModel } from '../../models/instance.js'

export default class InstanceList extends CloudCommand {
  static override description = 'List all instances for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'instance:list',
    'instance:list --json --fields=id,name,size',
    'instance:list --type=managed_queue',
  )

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    type: filterFlag('type', instanceTypeValues),
    size: filterFlag('size'),
    'scaling-type': filterFlag('scaling type', instanceScalingTypeValues),
  }

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceList)
    const { ui, context } = await this.begin('Instances', flags)
    const filters = {
      name: filterValue('name', flags.name),
      type: filterValue('type', flags.type, instanceTypeValues),
      size: filterValue('size', flags.size),
      scalingType: filterValue('scaling-type', flags['scaling-type'], instanceScalingTypeValues),
    }

    const environment = await resolveEnvironment(context, args.environment)

    await this.browse(
      ui,
      (page, name) =>
        fetchInstances(context, environment.id, page, { ...filters, name: name ?? filters.name }),
      {
        label: 'Instance',
        fetching: 'Fetching instances...',
        filtersByName: true,
        empty: 'No instances found.',
        id: (instance) => instance.id,
        columns: INSTANCE_COLUMNS,
        opens: 'instance:get',
      },
    )
  }
}
