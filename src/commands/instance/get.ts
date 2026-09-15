import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { InstanceModel, replicaRange } from '../../models/instance.js'

export default class InstanceGet extends CloudCommand {
  static override description = 'Get instance details'

  static override args = {
    instance: Args.string({ description: 'The instance ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> instance:get',
    '<%= config.bin %> instance:get web --json',
  ]

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Instance Details')

    const client = await this.client(ui)

    const instance = await resolveInstance(
      { client, ui, interactive: this.isInteractive },
      args.instance,
      { announce: false },
    )

    this.emitJsonAndExit(instance)

    ui.dataList([
      ['Name', instance.name],
      ['ID', instance.id],
      ['Type', instance.type],
      ['Size', instance.size],
      ['Replicas', replicaRange(instance)],
      ['Scheduler', instance.usesScheduler ? 'Yes' : 'No'],
      ['Scaling CPU Threshold', `${instance.scalingCpuThresholdPercentage ?? ''}%`],
      ['Scaling Memory Threshold', `${instance.scalingMemoryThresholdPercentage ?? ''}%`],
      ['Background Processes', String(instance.backgroundProcessIds.length)],
    ])
  }
}
