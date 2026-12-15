import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { InstanceScalingType, RequestBody } from '../../api/requests.js'
import { asInstanceSize, oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli, booleanFlag, isTrue } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import type { Form } from '@laravel/baton/core'
import { fetchInstanceSizes, sizeOption } from '../../core/instance-sizes.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { runsPhp } from '../../models/environment.js'
import { InstanceModel } from '../../models/instance.js'
import type { Instance } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { cloud } from '../../core/laravel-cli.js'

const SCALING_TYPES: InstanceScalingType[] = ['none', 'custom', 'auto']

const CUSTOM = 'custom'

type Body = RequestBody<'/environments/{environment}/instances', 'post'>

export default class InstanceCreate extends CloudCommand {
  static override description = 'Create a new instance'

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = cli(
    'instance:create',
    'instance:create --name=web --size=pro.c-1vcpu-1gb',
  )

  static override flags = {
    name: Flags.string({ description: 'Instance name' }),
    type: Flags.string({
      description: 'Instance type. Only service — a worker cluster — is creatable here',
      default: 'service',
    }),
    size: Flags.string({
      description: `Instance size (see the General group in ${cloud()} instance:sizes)`,
    }),
    'scaling-type': Flags.string({
      description: `Autoscaling type (${SCALING_TYPES.join(', ')})`,
    }),
    'min-replicas': Flags.string({ description: 'Fewest replicas to run' }),
    'max-replicas': Flags.string({ description: 'Most replicas to scale up to' }),
    'scaling-cpu-threshold-percentage': Flags.string({
      description: 'CPU use, in percent, that adds a replica (50-95)',
    }),
    'scaling-memory-threshold-percentage': Flags.string({
      description: 'Memory use, in percent, that adds a replica (50-95)',
    }),
    'uses-scheduler': booleanFlag({ description: 'Run the Laravel or Symfony scheduler' }),
    'scale-to-zero': booleanFlag({
      description: 'Scale to zero with the app cluster, waking on traffic',
    }),
  }

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceCreate)
    const ui = this.open('Create Instance', flags)

    // Ahead of the client and the environment: nothing should be fetched or asked for a run that
    // cannot produce the instance being asked for.
    const type = instanceTypeFrom(flags.type)

    const { client, context } = await this.connect(ui)
    const form = this.form(ui, { flags, args })

    const environment = await resolveEnvironment(context, args.environment)

    const instance = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? '', required: true }),
      })

      const sizes = await fetchInstanceSizes(context, 'general')

      const size = await form.field<string>('size', {
        prompt: () =>
          ui.select({
            label: 'Size',
            options: sizes.map(sizeOption),
            searchable: true,
          }),
      })

      const scalingType = scalingTypeFrom(
        await form.field<string>('scaling_type', {
          prompt: (current) =>
            ui.select({
              label: 'Autoscaling',
              options: [
                { value: 'none', label: 'None: a fixed number of replicas' },
                { value: CUSTOM, label: 'Custom: scale between replica limits you set' },
                { value: 'auto', label: 'Auto: scale within your plan’s limits' },
              ],
              defaultValue: current ?? CUSTOM,
            }),
          fallback: () => 'none',
        }),
      )

      const custom = scalingType === CUSTOM

      // Auto takes its bounds from the plan, and Cloud rejects replicas sent alongside it.
      const replicas = scalingType === 'auto' ? {} : await this.replicas(form, ui, custom)

      const thresholds = custom
        ? {
            scaling_cpu_threshold_percentage: await this.threshold(
              form,
              ui,
              'scaling_cpu_threshold_percentage',
              'Scaling CPU threshold percentage',
            ),
            scaling_memory_threshold_percentage: await this.threshold(
              form,
              ui,
              'scaling_memory_threshold_percentage',
              'Scaling memory threshold percentage',
            ),
          }
        : {}

      // Cloud schedules only PHP apps; elsewhere the question has one answer.
      const usesScheduler = await form.field<boolean>('uses_scheduler', {
        prompt: async () =>
          runsPhp(environment) &&
          (await ui.confirm({ label: 'Use scheduler?', defaultValue: false })),
        fallback: () => false,
        parse: isTrue,
      })

      // This makes a worker cluster, and a worker cluster's scale-to-zero has no delay of its
      // own: it follows the app cluster down and wakes on traffic. So the question is yes or no,
      // and the app cluster's delay is set on the app cluster.
      //
      // Offered on by default only when the app cluster sleeps, since there is nothing to follow
      // otherwise — the dashboard disables the switch outright in that case.
      const sleepWithApp = await form.field<boolean>('sleep_with_app', {
        flag: 'scale-to-zero',
        prompt: () =>
          ui.confirm({
            label: 'Scale to zero with the app cluster?',
            defaultValue: environment.usesHibernation,
          }),
        fallback: () => environment.usesHibernation,
        parse: isTrue,
      })

      return ui.spin('Creating instance...', () =>
        createInstance(client, environment.id, {
          name,
          type,
          size: asInstanceSize(size),
          scaling_type: scalingType,
          ...replicas,
          uses_scheduler: usesScheduler,
          sleep_with_app: sleepWithApp,
          ...thresholds,
        }),
      )
    })

    this.respond(instance)

    ui.success(`Instance \`${instance.name}\` created.`)
  }

  private async replicas(
    form: Form,
    ui: Ui,
    custom: boolean,
  ): Promise<{ min_replicas: number; max_replicas: number }> {
    const minReplicas = await form.field<number>('min_replicas', {
      prompt: async (current) =>
        custom
          ? ((await ui.number({
              label: 'Minimum replicas',
              defaultValue: current ?? 1,
              min: 1,
              max: 10,
            })) ?? 1)
          : 1,
      fallback: () => 1,
      parse: Number,
    })

    const maxReplicas = await form.field<number>('max_replicas', {
      prompt: async (current) =>
        custom
          ? ((await ui.number({
              label: 'Maximum replicas',
              defaultValue: current ?? minReplicas,
              min: minReplicas,
              max: 10,
            })) ?? minReplicas)
          : minReplicas,
      fallback: () => minReplicas,
      parse: Number,
    })

    return { min_replicas: minReplicas, max_replicas: maxReplicas }
  }

  /** CPU and memory are asked for identically, and only under custom scaling. */
  private threshold(form: Form, ui: Ui, key: string, label: string): Promise<number> {
    return form.field<number>(key, {
      prompt: async (current) =>
        (await ui.number({ label, defaultValue: current ?? 50, min: 50, max: 95 })) ?? 50,
      fallback: () => 50,
      parse: Number,
    })
  }
}

/**
 * Only a worker cluster can be created here.
 *
 * The API takes `service` or `managed_queue` and nothing else — an app cluster is not creatable at
 * all, it comes with its environment. The flag was declared, documented as `app|worker` and then
 * never read, so both values it advertised were wrong and neither did anything. `worker` is kept
 * because that is what a service instance is called everywhere a person sees it.
 */
function instanceTypeFrom(value: string): 'service' {
  const wanted = value.trim().toLowerCase()

  if (wanted === 'service' || wanted === 'worker') {
    return 'service'
  }

  if (wanted === 'app') {
    throw new CloudError(
      `An app cluster comes with its environment and cannot be created. Run \`${cloud()} instance:update\` to change the one already there.`,
    )
  }

  if (wanted === 'queue' || wanted === 'managed_queue' || wanted === 'managed-queue') {
    throw new CloudError(`Run \`${cloud()} managed-queue:create\` to create a managed queue.`)
  }

  throw new CloudError(
    `Invalid --type value "${value}". This command creates worker clusters, so pass service; run \`${cloud()} managed-queue:create\` for a queue.`,
  )
}

function scalingTypeFrom(value: string): InstanceScalingType {
  const wanted = oneOf(SCALING_TYPES, value.trim().toLowerCase())

  if (wanted === undefined) {
    throw new CloudError(
      `Invalid --scaling-type value "${value}". Must be one of: ${SCALING_TYPES.join(', ')}`,
    )
  }

  return wanted
}

async function createInstance(
  client: CloudClient,
  environmentId: string,
  body: Body,
): Promise<Instance> {
  const { data } = await client.POST('/environments/{environment}/instances', {
    params: { path: { environment: environmentId } },
    body,
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created instance.')
  }

  return InstanceModel.fromResource(data.data)
}
