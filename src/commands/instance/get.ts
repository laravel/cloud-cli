import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { InstanceModel, replicaRange } from '../../models/instance.js'
import type { Instance } from '../../models/types.js'
import type { DataListEntry } from '../../ui/components/DataList.js'

export default class InstanceGet extends CloudCommand {
  static override description = 'Get instance details'

  static override args = {
    instance: Args.string({ description: 'The instance ID or name' }),
  }

  static override examples = cli('instance:get', 'instance:get web --json')

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceGet)
    const { ui, context } = await this.begin('Instance Details', flags)

    const instance = await resolveInstance(context, args.instance, { announce: false })

    this.emitJsonAndExit(instance)

    ui.dataList([
      ['Name', instance.name],
      ['ID', instance.id],
      ['Type', instance.type],
      ['Size', instance.size],
      ['Replicas', replicaRange(instance)],
      ['Scaling Type', instance.scalingType],
      ['Scheduler', instance.usesScheduler ? 'Yes' : 'No'],
      ['Scaling CPU Threshold', `${instance.scalingCpuThresholdPercentage ?? ''}%`],
      ['Scaling Memory Threshold', `${instance.scalingMemoryThresholdPercentage ?? ''}%`],
      ['Background Processes', String(instance.backgroundProcessIds.length)],
      ...queueRows(instance),
    ])
  }
}

/**
 * A managed queue's own state, and only a managed queue's.
 *
 * `managed-queue:pause` could pause one and nothing would then say it was paused. The rows are
 * filtered by type for the reason `instance:update` filters its settings: they are meaningless on
 * an app or service instance, and the API ignores them there.
 */
function queueRows(instance: Instance): DataListEntry[] {
  if (instance.type !== 'managed_queue') {
    return []
  }

  return [
    ['Queue Status', instance.queueStatus],
    ['Paused', instance.paused === null ? null : instance.paused ? 'Yes' : 'No'],
    ['Default Queue', instance.isDefault === null ? null : instance.isDefault ? 'Yes' : 'No'],
    ['Visibility Timeout', seconds(instance.visibilityTimeout)],
    ['Shutdown Timeout', seconds(instance.shutdownTimeout)],
    // Previous-generation queues only — the current generation scales on queue pressure and
    // leaves this null, where a row saying nothing is a row worth leaving out.
    ...(instance.pollingInterval === null
      ? []
      : ([['Polling Interval', seconds(instance.pollingInterval)]] as DataListEntry[])),
  ]
}

const seconds = (value: number | null): string | null => (value === null ? null : `${value}s`)
