import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { timestamp } from '../../core/format.js'
import { CHECKS, checkName, formatProbe } from '../../core/instance-probes.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { runsLaravel } from '../../models/environment.js'
import { InstanceModel, replicaRange } from '../../models/instance.js'
import type { Instance } from '../../models/types.js'
import type { DetailEntry } from '@laravel/baton/components'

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

    this.respond(instance)

    ui.details([
      { label: 'Name', value: instance.name },
      { label: 'ID', value: instance.id },
      { label: 'Type', value: instance.type },
      { label: 'Size', value: instance.size },
      { label: 'Replicas', value: replicaRange(instance) },
      { label: 'Scaling Type', value: instance.scalingType },
      { label: 'Scheduler', value: instance.usesScheduler ? 'Yes' : 'No' },
      { label: 'Scaling CPU Threshold', value: `${instance.scalingCpuThresholdPercentage ?? ''}%` },
      {
        label: 'Scaling Memory Threshold',
        value: `${instance.scalingMemoryThresholdPercentage ?? ''}%`,
      },
      { label: 'Background Processes', value: String(instance.backgroundProcessIds.length) },
      ...appRows(instance),
      ...retirementRows(instance),
      ...queueRows(instance),
    ])
  }
}

/** Scale to zero, Octane, Inertia SSR and the health checks, which only an app cluster has. */
function appRows(instance: Instance): DetailEntry[] {
  if (instance.type !== 'app') {
    return []
  }

  return [
    ...(runsLaravel(instance.environment)
      ? [
          { label: 'Octane', value: yesNo(instance.usesOctane) },
          { label: 'Inertia SSR', value: yesNo(instance.usesInertiaSsr) },
        ]
      : []),
    {
      label: 'Scale to Zero',
      value:
        instance.hibernationTimeout === null
          ? 'Off'
          : `After ${instance.hibernationTimeout} min of inactivity`,
    },
    ...CHECKS.map((check) => ({
      label: `${checkName(check)} Check`,
      value: formatProbe(instance.probes?.[check]),
    })),
  ]
}

/** Shown only for an instance on a discontinued size, which is the only one that has them. */
function retirementRows(instance: Instance): DetailEntry[] {
  return [
    ...(instance.retireAt === null
      ? []
      : [{ label: 'Retires At', value: timestamp(instance.retireAt) }]),
    ...(instance.retiredAt === null
      ? []
      : [{ label: 'Retired At', value: timestamp(instance.retiredAt) }]),
  ]
}

/**
 * A managed queue's own state, and only a managed queue's.
 *
 * `managed-queue:pause` could pause one and nothing would then say it was paused. The rows are
 * filtered by type for the reason `instance:update` filters its settings: they are meaningless on
 * an app or service instance, and the API ignores them there.
 */
function queueRows(instance: Instance): DetailEntry[] {
  if (instance.type !== 'managed_queue') {
    return []
  }

  return [
    { label: 'Queue Type', value: queueTypeLabel(instance.queueType) },
    { label: 'Queue Status', value: instance.queueStatus },
    { label: 'Paused', value: yesNo(instance.paused) },
    { label: 'Default Queue', value: yesNo(instance.isDefault) },
    { label: 'Visibility Timeout', value: seconds(instance.visibilityTimeout) },
    { label: 'Shutdown Timeout', value: seconds(instance.shutdownTimeout) },
    // Previous-generation queues only — the current generation scales on queue pressure and
    // leaves this null, where a row saying nothing is a row worth leaving out.
    ...(instance.pollingInterval === null
      ? []
      : ([
          { label: 'Polling Interval', value: seconds(instance.pollingInterval) },
        ] as DetailEntry[])),
  ]
}

const seconds = (value: number | null): string | null => (value === null ? null : `${value}s`)

const yesNo = (value: boolean | null): string | null =>
  value === null ? null : value ? 'Yes' : 'No'

const queueTypeLabel = (type: string | null): string | null =>
  type === null ? null : type === 'fifo' ? 'FIFO' : 'Standard'
