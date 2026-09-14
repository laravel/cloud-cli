import { Args, Flags } from '@oclif/core'
import type { InstanceScalingType, RequestBody } from '../../api/requests.js'
import { asInstanceSize, oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchInstanceSizes } from '../../core/instance-sizes.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { InstanceModel } from '../../models/instance.js'
import type { Instance } from '../../models/types.js'

type Value = string | number | boolean

type Field = {
  key: string
  flag: string
  /** Names the field in the multiselect and in the change report. */
  label: string
  was: string
  ask: (context: ResolverContext, instance: Instance, current: Value | undefined) => Promise<Value>
  /**
   * Writes the answer into the request. A descriptor knows its own field and the type the API
   * wants for it, which is also where a string off a flag becomes the number the API expects —
   * `body[field.key] = value` can express neither.
   */
  write: (body: Body, value: Value) => void
}

const SCALING_TYPES: { value: InstanceScalingType; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'custom', label: 'Custom' },
  { value: 'auto', label: 'Auto' },
]

/** `--hibernation` became `--scale-to-zero`; the old spellings still work. */
const DEPRECATED_FLAGS: Record<string, string> = {
  hibernation: 'scale-to-zero',
  'hibernation-timeout': 'scale-to-zero-timeout',
}

type Body = RequestBody<'/instances/{instance}', 'patch'>

export default class InstanceUpdate extends CloudCommand {
  static override description = 'Update an instance'

  static override args = {
    instance: Args.string({ description: 'The instance ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> instance:update',
    '<%= config.bin %> instance:update web --max-replicas=4',
  ]

  static override flags = {
    size: Flags.string({ description: 'Instance size' }),
    'min-replicas': Flags.string({ description: 'Minimum replicas' }),
    'max-replicas': Flags.string({ description: 'Maximum replicas' }),
    'scaling-type': Flags.string({ description: 'Scaling type' }),
    'uses-scheduler': Flags.string({ description: 'Uses scheduler' }),
    'scaling-cpu-threshold-percentage': Flags.string({
      description: 'Scaling CPU threshold percentage',
    }),
    'scaling-memory-threshold-percentage': Flags.string({
      description: 'Scaling memory threshold percentage',
    }),
    'uses-octane': Flags.string({ description: 'Uses Octane' }),
    'uses-inertia-ssr': Flags.string({ description: 'Uses Inertia SSR' }),
    'scale-to-zero': Flags.string({ description: 'Uses scale to zero' }),
    'scale-to-zero-timeout': Flags.string({ description: 'Scale to zero timeout' }),
    hibernation: Flags.string({ description: 'Deprecated alias for --scale-to-zero' }),
    'hibernation-timeout': Flags.string({
      description: 'Deprecated alias for --scale-to-zero-timeout',
    }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating Instance')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const given = withDeprecatedFlags(flags as Record<string, unknown>)
    const form = this.form(ui, { flags: given, args })

    const instance = await resolveInstance(context, args.instance)
    const fields = fieldsFor(instance)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      fields,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag]

      if (typeof passed === 'string') {
        this.reportChange(ui, field.label, field.was === '' ? null : field.was, passed)
      }
    }

    await this.confirmUpdate(ui, 'instance', fromFlags)

    const updated = await form.submit(async () => {
      const body: Record<string, Value> = {}

      for (const field of changing) {
        const value = await form.field<Value>(field.key, {
          flag: field.flag,
          prompt: (current) => field.ask(context, instance, current),
          parse: parseValue,
        })

        field.write(body, value)
      }

      return ui.spin('Updating instance...', () => update(context, instance.id, body))
    })

    this.emitJsonAndExit(updated)

    ui.success('Instance updated')
    ui.outro()
  }
}

/** The old flag stands in for the new one only when the new one was not given. */
function withDeprecatedFlags(flags: Record<string, unknown>): Record<string, unknown> {
  const merged = { ...flags }

  for (const [deprecated, current] of Object.entries(DEPRECATED_FLAGS)) {
    if (merged[deprecated] !== undefined && merged[current] === undefined) {
      merged[current] = merged[deprecated]
    }
  }

  return merged
}

/** `true`/`false` become booleans; anything else the API wants as a number is left to it. */
const parseValue = (raw: string): Value =>
  raw === 'true' || raw === 'false' ? raw === 'true' : raw

const asBoolean = (value: Value | undefined, fallback: boolean): boolean =>
  value === undefined ? fallback : value === true || value === 'true' || value === '1'

const asNumber = (value: Value | undefined, fallback: number): number =>
  value === undefined || value === '' ? fallback : Number(value)

function fieldsFor(instance: Instance): Field[] {
  const environment = instance.environment

  return [
    {
      key: 'size',
      flag: 'size',
      label: 'Size',
      was: instance.size,
      ask: async (context, _instance, current) =>
        context.ui.select({
          label: 'Size',
          options: (await fetchInstanceSizes(context)).map((size) => ({
            value: size.name,
            label: size.description,
          })),
          defaultValue: current === undefined ? instance.size : String(current),
        }),
      write: (body, value) => {
        body.size = asInstanceSize(String(value))
      },
    },
    replicas(
      'min_replicas',
      'min-replicas',
      'Min replicas',
      'Minimum replicas',
      instance.minReplicas,
    ),
    replicas(
      'max_replicas',
      'max-replicas',
      'Max replicas',
      'Maximum replicas',
      instance.maxReplicas,
    ),
    {
      key: 'scaling_type',
      flag: 'scaling-type',
      label: 'Scaling type',
      was: instance.scalingType,
      ask: (context, _instance, current) =>
        context.ui.select({
          label: 'Scaling type',
          options: SCALING_TYPES,
          defaultValue: current === undefined ? instance.scalingType : String(current),
        }),
      write: (body, value) => {
        const scaling = oneOf(
          SCALING_TYPES.map((option) => option.value),
          String(value),
        )

        // A bad `--scaling-type` is left out rather than sent; the API names the field either way.
        if (scaling !== undefined) {
          body.scaling_type = scaling
        }
      },
    },
    toggle('uses_scheduler', 'uses-scheduler', 'Uses scheduler', 'Use scheduler?', {
      was: instance.usesScheduler,
      defaultValue: false,
    }),
    threshold(
      'scaling_cpu_threshold_percentage',
      'scaling-cpu-threshold-percentage',
      'Scaling CPU threshold percentage',
      instance.scalingCpuThresholdPercentage,
    ),
    threshold(
      'scaling_memory_threshold_percentage',
      'scaling-memory-threshold-percentage',
      'Scaling memory threshold percentage',
      instance.scalingMemoryThresholdPercentage,
    ),
    toggle('uses_octane', 'uses-octane', 'Octane', 'Use Octane?', {
      was: environment?.usesOctane ?? null,
      defaultValue: false,
    }),
    toggle('uses_inertia_ssr', 'uses-inertia-ssr', 'Inertia SSR', 'Use Inertia SSR?', {
      was: null,
      defaultValue: false,
    }),
    toggle('uses_sleep_mode', 'scale-to-zero', 'Scale to zero', 'Use scale to zero?', {
      was: environment?.usesHibernation ?? null,
      defaultValue: environment?.usesHibernation ?? true,
      seeded: true,
    }),
    {
      key: 'sleep_timeout',
      flag: 'scale-to-zero-timeout',
      label: 'Scale to zero timeout',
      was: '',
      ask: async (context, _instance, current) =>
        (await context.ui.number({
          label: 'Scale to zero timeout',
          ...(current === undefined ? {} : { defaultValue: Number(current) }),
          min: 1,
          max: 60,
        })) ?? '',
      write: (body, value) => {
        body.sleep_timeout = Number(value)
      },
    },
  ]
}

const replicas = (
  key: 'min_replicas' | 'max_replicas',
  flag: string,
  label: string,
  prompt: string,
  current: number,
): Field => ({
  key,
  flag,
  label,
  write: (body, value) => {
    body[key] = Number(value)
  },
  was: String(current),
  ask: async (context, _instance, value) =>
    (await context.ui.number({
      label: prompt,
      defaultValue: asNumber(value, current),
      min: 1,
      max: 10,
    })) ?? current,
})

const threshold = (
  key: 'scaling_cpu_threshold_percentage' | 'scaling_memory_threshold_percentage',
  flag: string,
  label: string,
  current: number | null,
): Field => ({
  key,
  flag,
  label,
  write: (body, value) => {
    body[key] = Number(value)
  },
  was: current === null ? '' : String(current),
  ask: async (context, _instance, value) =>
    (await context.ui.number({
      label,
      defaultValue: asNumber(value, current ?? 50),
      min: 50,
      max: 95,
    })) ??
    current ??
    50,
})

/**
 * The confirms. Most of them ignore what a rejected attempt carried and open on a fixed answer,
 * which is what the PHP does — only scale-to-zero is seeded from the value that came back.
 */
const toggle = (
  key: 'uses_scheduler' | 'uses_octane' | 'uses_inertia_ssr' | 'uses_sleep_mode',
  flag: string,
  label: string,
  prompt: string,
  options: { was: boolean | null; defaultValue: boolean; seeded?: boolean },
): Field => ({
  key,
  flag,
  label,
  write: (body, value) => {
    body[key] = value === true || value === 'true' || value === '1'
  },
  was: options.was === null ? '' : String(options.was),
  ask: (context, _instance, value) =>
    context.ui.confirm({
      label: prompt,
      defaultValue:
        options.seeded === true ? asBoolean(value, options.defaultValue) : options.defaultValue,
    }),
})

async function update(
  context: ResolverContext,
  id: string,
  body: Record<string, Value>,
): Promise<Instance> {
  await context.client.PATCH('/instances/{instance}', {
    params: { path: { instance: id } },
    body,
  })

  return resolveInstance(context, id, { announce: false })
}
