import { Args, Flags } from '@oclif/core'
import type { InstanceScalingType, RequestBody } from '../../api/requests.js'
import { asInstanceSize, oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli, booleanFlag, booleanWord, isTrue } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { orList } from '../../core/format.js'
import { writeWarningJson } from '@laravel/baton/core'
import {
  categoryForInstanceType,
  fetchInstanceSizes,
  sizeOption,
} from '../../core/instance-sizes.js'
import {
  askProbe,
  askProbes,
  CHECKS,
  checkLabel,
  formatProbe,
  mergeProbes,
  parseProbe,
  type Check,
  type ProbeChanges,
} from '../../core/instance-probes.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { runsLaravel, runsPhp } from '../../models/environment.js'
import { InstanceModel } from '../../models/instance.js'
import type { Instance } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { cloud } from '../../core/laravel-cli.js'

type Value = string | number | boolean

type Field = {
  key: string
  flag: string
  /** How a refusal names the flag, where `flag` stands for several. */
  named?: string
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
  /**
   * The instance types this setting exists on; absent means all of them.
   *
   * Four settings belong to one type and are **silently dropped** on the others: the API reads
   * hibernation, Octane and Inertia only on an app instance, and `sleep_with_app` only on a
   * service, answering 200 with nothing changed either way. Offering them regardless meant a
   * prompt, a change report and a success line for a request the API threw away.
   */
  types?: readonly string[]
  /**
   * Whether the multiselect lists it for what the environment runs; absent means always. Unlike
   * `types`, a flag is sent regardless: nobody has checked that the API ignores these elsewhere.
   */
  offered?: boolean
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

  static override examples = cli('instance:update', 'instance:update web --max-replicas=4')

  static override flags = {
    size: Flags.string({
      description: `Instance size (see the instance's group in ${cloud()} instance:sizes)`,
    }),
    'min-replicas': Flags.string({ description: 'Fewest replicas to run' }),
    'max-replicas': Flags.string({ description: 'Most replicas to scale up to' }),
    'scaling-type': Flags.string({
      description: `Scaling type (${SCALING_TYPES.map((type) => type.value).join(', ')})`,
    }),
    'uses-scheduler': booleanFlag({ description: 'Run the Laravel or Symfony scheduler' }),
    'scaling-cpu-threshold-percentage': Flags.string({
      description: 'CPU use, in percent, that adds a replica (50-95)',
    }),
    'scaling-memory-threshold-percentage': Flags.string({
      description: 'Memory use, in percent, that adds a replica (50-95)',
    }),
    'uses-octane': booleanFlag({
      description: 'Serve the application with Laravel Octane (app clusters only)',
    }),
    'uses-inertia-ssr': booleanFlag({
      description: 'Pre-render Inertia pages on the server (app clusters only)',
    }),
    'scale-to-zero': Flags.string({
      description:
        'Scale to zero when idle. An app cluster takes the minutes of quiet; a worker cluster takes true or false',
    }),
    'scale-to-zero-timeout': Flags.string({ description: 'Scale to zero timeout, in minutes' }),
    'visibility-timeout': Flags.string({
      description: 'Seconds an in-flight job stays hidden from other workers (managed queue only)',
    }),
    'shutdown-timeout': Flags.string({
      description:
        'Seconds a worker has to finish its job before shutting down (managed queue only)',
    }),
    'startup-probe': Flags.string({
      description:
        'Startup check as comma-separated key=value pairs of path, port, delay, interval, timeout, tries (e.g. "path=/up,tries=60"), or none to remove it (app clusters only)',
    }),
    'readiness-probe': Flags.string({
      description: 'Readiness check, in the same form as --startup-probe',
    }),
    'liveness-probe': Flags.string({
      description: 'Liveness check, in the same form as --startup-probe',
    }),
    'remove-probes': Flags.boolean({ description: 'Remove every custom health check' }),
    hibernation: Flags.string({ description: 'Deprecated alias for --scale-to-zero' }),
    'hibernation-timeout': Flags.string({
      description: 'Deprecated alias for --scale-to-zero-timeout',
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceUpdate)
    const { ui, context } = await this.begin('Update Instance', flags)
    const given = foldScaleToZero(withDeprecatedFlags(flags as Record<string, unknown>))
    const probeFlags = CHECKS.filter((check) => flags[`${check}-probe`] !== undefined)

    if (flags['remove-probes'] && probeFlags.length > 0) {
      throw new CloudError('Use either --remove-probes or the --*-probe options, not both.')
    }

    delete given['remove-probes']

    for (const check of CHECKS) {
      delete given[`${check}-probe`]
    }

    const instance = await resolveInstance(context, args.instance)
    const changes = flags['remove-probes']
      ? { startup: null, readiness: null, liveness: null }
      : await probesFromFlags(ui, instance, probeFlags, flags, this.isInteractive)

    if (changes !== undefined) {
      given[PROBES_FLAG] = JSON.stringify(changes)
    }

    const form = this.form(ui, { flags: given, args })
    const all = fieldsFor(instance)
    const applies = (field: Field): boolean =>
      field.types === undefined || field.types.includes(instance.type)

    // Named outright rather than ignored: the API drops these without a word, so a run that said
    // nothing would report success for a setting it never changed.
    const wrong = all.find((field) => !applies(field) && given[field.flag] !== undefined)

    if (wrong !== undefined) {
      throw new CloudError(
        `${wrong.named ?? `--${wrong.flag}`} applies only to ${orList(wrong.types ?? [])} instances, and ${instance.name} is ${article(instance.type)} ${instance.type} instance.`,
      )
    }

    const fields = all.filter(
      (field) => applies(field) && (field.offered !== false || given[field.flag] !== undefined),
    )

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      fields,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag]

      if (field.flag === PROBES_FLAG && changes !== undefined) {
        reportProbes(ui, instance, changes)

        continue
      }

      if (typeof passed === 'string') {
        ui.change(field.label, field.was === '' ? null : field.was, passed)
      }
    }

    await this.confirmUpdate(ui, 'instance', fromFlags)

    let sent: Body = {}

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        const value = await form.field<Value>(field.key, {
          flag: field.flag,
          prompt: (current) => field.ask(context, instance, current),
          parse: parseValue,
        })

        field.write(body, value)
      }

      sent = body

      return ui.spin('Updating instance...', () => update(context, instance.id, body))
    })

    for (const flag of ignoredTimeouts(sent, updated)) {
      const message = `Laravel Cloud ignored --${flag}. Without the advanced managed queues entitlement it manages the queue timeouts itself.`

      // A script is the one most likely to be told nothing: the payload below is the instance,
      // and by itself it reads as a successful change.
      if (this.jsonEnabled()) {
        writeWarningJson(message)
      } else {
        ui.warning(message)
      }
    }

    this.respond(updated)

    ui.success(`Instance \`${updated.name}\` updated.`)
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

/** Minutes, when scale to zero is switched on for an app cluster that has never had it. */
const DEFAULT_TIMEOUT = 5

/** The three `--*-probe` flags and `--remove-probes`, folded into one field the form can carry. */
const PROBES_FLAG = 'probes'

/**
 * What the probe flags ask for, by check, or `undefined` when none was given.
 *
 * A bad value is refused before anything is sent. Someone at a terminal is asked for that check
 * instead, starting from what is in force.
 */
async function probesFromFlags(
  ui: Ui,
  instance: Instance,
  checks: readonly Check[],
  flags: Record<string, unknown>,
  interactive: boolean,
): Promise<ProbeChanges | undefined> {
  if (checks.length === 0) {
    return undefined
  }

  const changes: ProbeChanges = {}

  for (const check of checks) {
    try {
      changes[check] = parseProbe(check, String(flags[`${check}-probe`]))
    } catch (error) {
      const message = `Invalid --${check}-probe value: ${(error as Error).message}`

      if (!interactive) {
        throw new CloudError(message, { code: 'invalid_usage' })
      }

      ui.error(message)
      changes[check] = await askProbe(ui, check, instance.probes?.[check] ?? null, undefined)
    }
  }

  return changes
}

function reportProbes(ui: Ui, instance: Instance, changes: ProbeChanges): void {
  for (const check of CHECKS) {
    const change = changes[check]

    if (change !== undefined) {
      ui.change(
        checkLabel(check),
        formatProbe(instance.probes?.[check]),
        change === null ? 'none' : formatProbe(change),
      )
    }
  }
}

/** Only the handful of instance type names ever reach it, and one of them starts with a vowel. */
const article = (noun: string): string => ('aeiou'.includes(noun[0] ?? '') ? 'an' : 'a')

const SWITCH_FLAG = 'scale-to-zero'
const TIMEOUT_FLAG = 'scale-to-zero-timeout'

/**
 * `--scale-to-zero` and `--scale-to-zero-timeout` are one API field.
 *
 * `hibernation_timeout` is null or a number of minutes, so the switch and the delay cannot be set
 * independently — and never really could: under the deprecated pair `sleep_timeout` was
 * `required_if:uses_sleep_mode,true`, so turning it on without a timeout has always been a 422.
 * The timeout wins wherever both are given, and an explicit `=false` turns it off whatever the
 * timeout says.
 */
function foldScaleToZero(flags: Record<string, unknown>): Record<string, unknown> {
  const timeout = flags[TIMEOUT_FLAG]

  if (timeout === undefined) {
    return flags
  }

  const merged = { ...flags }

  delete merged[TIMEOUT_FLAG]

  if (merged[SWITCH_FLAG] !== 'false') {
    merged[SWITCH_FLAG] = timeout
  }

  return merged
}

/**
 * A worker cluster has no delay to set — it sleeps when the app cluster does — so a number here
 * is someone reaching for the app cluster's setting on the wrong instance.
 */
function followsApp(value: Value): boolean {
  const word = typeof value === 'string' ? booleanWord(value) : undefined

  if (value === true || word === true) {
    return true
  }

  if (value === false || value === '' || word === false) {
    return false
  }

  throw new CloudError(
    `A worker cluster scales to zero with the app cluster and has no delay of its own, so --scale-to-zero takes true or false here, not "${String(value)}". The delay is set on the app cluster.`,
  )
}

/** `null` turns hibernation off; anything else is the minutes of quiet before it starts. */
function hibernationTimeout(value: Value): number | null {
  // A digit is minutes here, not a yes or no: `--scale-to-zero=1` is one minute of quiet.
  const word = typeof value === 'string' && !/^\d+$/.test(value) ? booleanWord(value) : undefined

  if (value === false || value === '' || word === false) {
    return null
  }

  // `true` is not a duration, and `Number(true)` is 1 — which would quietly mean one minute.
  const minutes = value === true || word === true ? Number.NaN : Number(value)

  if (!Number.isInteger(minutes) || minutes < 1) {
    throw new CloudError(
      `An app cluster scales to zero after a stretch of inactivity, so --scale-to-zero takes a whole number of minutes, not "${String(value)}". Pass --scale-to-zero=false to turn it off.`,
    )
  }

  return minutes
}

/** `true`/`false` become booleans; anything else the API wants as a number is left to it. */
const parseValue = (raw: string): Value =>
  raw === 'true' || raw === 'false' ? raw === 'true' : raw

const asBoolean = (value: Value | undefined, fallback: boolean): boolean =>
  value === undefined ? fallback : isTrue(value)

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
          options: (await fetchInstanceSizes(context, categoryForInstanceType(instance.type))).map(
            sizeOption,
          ),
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
    {
      ...toggle('uses_scheduler', 'uses-scheduler', 'Uses scheduler', 'Use scheduler?', {
        was: instance.usesScheduler,
        defaultValue: false,
      }),
      offered: runsPhp(environment),
    },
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
    {
      ...toggle('uses_octane', 'uses-octane', 'Octane', 'Use Octane?', {
        was: instance.usesOctane,
        defaultValue: instance.usesOctane ?? false,
      }),
      types: ['app'],
      offered: runsLaravel(environment),
    },
    {
      ...toggle('uses_inertia_ssr', 'uses-inertia-ssr', 'Inertia SSR', 'Use Inertia SSR?', {
        was: instance.usesInertiaSsr,
        defaultValue: instance.usesInertiaSsr ?? false,
      }),
      types: ['app'],
      offered: runsLaravel(environment),
    },
    scaleToZero(instance),
    {
      key: 'probes',
      flag: PROBES_FLAG,
      named: '--startup-probe, --readiness-probe, --liveness-probe and --remove-probes',
      label: 'Health checks',
      was: '',
      types: ['app'],
      ask: async (context, _instance, current) =>
        JSON.stringify(
          await askProbes(
            context.ui,
            instance.probes,
            typeof current === 'string' ? (JSON.parse(current) as ProbeChanges) : {},
          ),
        ),
      write: (body, value) => {
        body.probes = mergeProbes(instance.probes, JSON.parse(String(value)) as ProbeChanges)
      },
    },
    queueSeconds('visibility_timeout', 'visibility-timeout', 'Visibility timeout', {
      hint: 'How long an in-flight job is hidden from other workers (0-43200)',
      current: instance.visibilityTimeout,
      fallback: 60,
      min: 0,
      max: 43_200,
    }),
    // No maximum: the ceiling is the organization's plan and its size, and nothing public says
    // what it is. Over it, the API's own message comes back through the form and asks again.
    queueSeconds('shutdown_timeout', 'shutdown-timeout', 'Shutdown timeout', {
      hint: 'Grace period for a worker to finish its current job before terminating',
      current: instance.shutdownTimeout,
      fallback: 90,
      min: 1,
    }),
  ]
}

/**
 * The two timeouts a managed queue keeps, and only a managed queue.
 *
 * Set on create and uneditable until now. The API drops both without a word on anything that is
 * not a queue, so `types` is what keeps them from being sent there — and on a current-generation
 * queue it drops them again unless the organization has the advanced managed queues entitlement,
 * which is what `ignoredTimeouts` looks for afterwards.
 */
const queueSeconds = (
  key: 'visibility_timeout' | 'shutdown_timeout',
  flag: string,
  label: string,
  options: { hint: string; current: number | null; fallback: number; min: number; max?: number },
): Field => ({
  key,
  flag,
  label,
  types: ['managed_queue'],
  was: options.current === null ? '' : String(options.current),
  write: (body, value) => {
    body[key] = Number(value)
  },
  ask: async (context, _instance, value) =>
    (await context.ui.number({
      label: `${label} (seconds)`,
      hint: options.hint,
      defaultValue: asNumber(value, options.current ?? options.fallback),
      min: options.min,
      ...(options.max === undefined ? {} : { max: options.max }),
    })) ??
    options.current ??
    options.fallback,
})

/**
 * Which of the timeouts the API took and threw away.
 *
 * Nothing public says whether an organization has the advanced managed queues entitlement, and
 * without it Cloud excludes both fields and answers 200 with the instance unchanged. What came
 * back is therefore the only way to know, and a run that said nothing here would report a change
 * that never happened.
 */
function ignoredTimeouts(sent: Body, updated: Instance): string[] {
  const inForce = {
    visibility_timeout: updated.visibilityTimeout,
    shutdown_timeout: updated.shutdownTimeout,
  }

  return Object.entries(inForce)
    .filter(([key, value]) => {
      const asked = sent[key as keyof typeof inForce]

      return asked !== undefined && asked !== value
    })
    .map(([key]) => key.replaceAll('_', '-'))
}

/**
 * Scale to zero: one setting to a person, two fields to the API.
 *
 * An app cluster sleeps after a stretch of quiet, so what it needs is a number of minutes
 * (`hibernation_timeout`). A worker cluster has no delay of its own — it follows the app cluster
 * down and wakes on traffic — so what it needs is yes or no (`sleep_with_app`). The command has
 * already resolved the instance, so it knows which question to ask, and nobody using it has to
 * learn that there are two fields or which one their cluster has.
 *
 * Neither exists on a queue, which is why this is absent there rather than answered.
 */
function scaleToZero(instance: Instance): Field {
  const worker = instance.type === 'service'

  return {
    key: worker ? 'sleep_with_app' : 'hibernation_timeout',
    flag: SWITCH_FLAG,
    label: 'Scale to zero',
    was: worker ? String(instance.sleepWithApp) : String(instance.hibernationTimeout ?? 'false'),
    ask: async (context, _instance, current) => {
      const on = await context.ui.confirm({
        label: worker ? 'Scale to zero with the app cluster?' : 'Use scale to zero?',
        defaultValue: onFrom(
          current,
          worker ? instance.sleepWithApp : instance.hibernationTimeout !== null,
        ),
      })

      if (!on || worker) {
        return on
      }

      // Yes and then an empty field means "on, with the usual delay". An empty answer writes
      // null, and null is how the API is told to switch it off — the opposite of what was said.
      const minutes = Number(current)
      const seeded =
        Number.isInteger(minutes) && minutes > 0
          ? minutes
          : (instance.hibernationTimeout ?? DEFAULT_TIMEOUT)

      return (
        (await context.ui.number({
          label: 'Minutes of inactivity before sleeping',
          defaultValue: seeded,
          min: 1,
        })) ?? seeded
      )
    },
    write: (body, value) => {
      if (worker) {
        body.sleep_with_app = followsApp(value)

        return
      }

      body.hibernation_timeout = hibernationTimeout(value)
    },
    // A managed queue has neither field, so it is not asked and a flag naming it is refused.
    types: ['app', 'service'],
  }
}

/** The confirm opens on what is in force, or on what a rejected attempt carried. */
const onFrom = (current: Value | undefined, inForce: boolean | undefined): boolean => {
  if (current === undefined) {
    return inForce ?? true
  }

  return current !== '' && current !== false && current !== 'false'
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
 * The confirms. Most open on a fixed answer rather than on what a rejected attempt carried; only
 * scale-to-zero is seeded from the value that came back.
 */
const toggle = (
  key: 'uses_scheduler' | 'uses_octane' | 'uses_inertia_ssr',
  flag: string,
  label: string,
  prompt: string,
  options: { was: boolean | null; defaultValue: boolean; seeded?: boolean },
): Field => ({
  key,
  flag,
  label,
  write: (body, value) => {
    body[key] = isTrue(value)
  },
  was: options.was === null ? '' : String(options.was),
  ask: (context, _instance, value) =>
    context.ui.confirm({
      label: prompt,
      defaultValue:
        options.seeded === true ? asBoolean(value, options.defaultValue) : options.defaultValue,
    }),
})

async function update(context: ResolverContext, id: string, body: Body): Promise<Instance> {
  await context.client.PATCH('/instances/{instance}', {
    params: { path: { instance: id } },
    body,
  })

  return resolveInstance(context, id, { announce: false })
}
