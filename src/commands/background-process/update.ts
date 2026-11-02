import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { daemonTypeValues } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { cli, booleanFlag, isTrue } from '@laravel/baton/oclif'
import { resolveBackgroundProcess } from '../../core/resolve-background-process.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { BackgroundProcessModel } from '../../models/background-process.js'
import type { BackgroundProcess } from '../../models/types.js'

type Value = string | number | boolean

type Field = {
  key: string
  flag: string
  label: string
  was: string
  /** The process type the field exists on; absent means both. */
  on?: ProcessType
  ask: (context: ResolverContext, current: Value | undefined) => Promise<Value>
  /**
   * Writes the answer where it belongs — the request for a process's own fields, the nested
   * `config` for a worker's. A descriptor knows its field's type, which is also where a string
   * off a flag becomes the number the API wants.
   */
  write: (body: Body, config: Config, value: Value) => void
}

/** Everything under `config`, which only a worker has. */
const WORKER_FIELDS = [
  { name: 'connection', flag: 'connection', label: 'Connection', kind: 'text' },
  {
    name: 'queue',
    flag: 'queue',
    label: 'Queue',
    kind: 'text',
    hint: 'Comma-separated for multiple queues',
  },
  {
    name: 'tries',
    flag: 'tries',
    label: 'Tries',
    kind: 'number',
    hint: 'Number of times a job should be attempted',
  },
  {
    name: 'backoff',
    flag: 'backoff',
    label: 'Backoff',
    kind: 'number',
    hint: 'Seconds before retrying a failed job',
  },
  {
    name: 'sleep',
    flag: 'sleep',
    label: 'Sleep',
    kind: 'number',
    hint: 'Seconds to sleep when no jobs available',
  },
  {
    name: 'rest',
    flag: 'rest',
    label: 'Rest',
    kind: 'number',
    hint: 'Seconds to rest between jobs',
  },
  {
    name: 'timeout',
    flag: 'timeout',
    label: 'Timeout',
    kind: 'number',
    hint: 'Seconds a job can run before timing out',
  },
  {
    name: 'force',
    flag: 'run-in-maintenance',
    label: 'Run in maintenance mode',
    kind: 'boolean',
    hint: 'Force the worker to run even in maintenance mode',
  },
] as const satisfies readonly {
  name: keyof BackgroundProcess
  flag: string
  label: string
  kind: 'text' | 'number' | 'boolean'
  hint?: string
}[]

type Body = RequestBody<'/background-processes/{backgroundProcess}', 'patch'>

type Config = NonNullable<Body['config']>

type ProcessType = (typeof daemonTypeValues)[number]

const TYPES: { value: ProcessType; label: string }[] = [
  { value: 'worker', label: 'Worker' },
  { value: 'custom', label: 'Custom' },
]

export default class BackgroundProcessUpdate extends CloudCommand {
  static override description = 'Update a background process'

  static override aliases = ['process:update']

  static override args = {
    process: Args.string({ description: 'The background process ID' }),
  }

  static override examples = cli(
    'background-process:update',
    'background-process:update --processes=3',
  )

  static override flags = {
    type: Flags.string({ description: `Process type (${daemonTypeValues.join(', ')})` }),
    command: Flags.string({ description: 'The command to run (custom type only)' }),
    processes: Flags.string({ description: 'Number of processes (1-10)' }),
    connection: Flags.string({ description: 'Queue connection (worker only)' }),
    queue: Flags.string({ description: 'Queue name(s), comma-separated (worker only)' }),
    tries: Flags.string({ description: 'Number of job attempts (worker only)' }),
    backoff: Flags.string({ description: 'Seconds before retry (worker only)' }),
    sleep: Flags.string({ description: 'Seconds to sleep when no jobs (worker only)' }),
    rest: Flags.string({ description: 'Seconds to rest between jobs (worker only)' }),
    timeout: Flags.string({ description: 'Job timeout in seconds (worker only)' }),
    'run-in-maintenance': booleanFlag({
      description:
        'Keep processing jobs while the application is in maintenance mode (worker only)',
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = BackgroundProcessModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessUpdate)
    const { ui, context } = await this.begin('Update Background Process', flags)
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const process = await resolveBackgroundProcess(context, args.process)
    const all = fieldsFor(process)
    const flagged = all.filter((field) => given[field.flag] !== undefined)
    const typeFlag = flags.type === undefined ? undefined : processType(flags.type)
    const target = typeFlag ?? process.type

    // A setting for the other type is refused rather than dropped: the API ignores it, and a run
    // that said nothing would report a change that never happened.
    const wrong = flagged.find((field) => field.on !== undefined && field.on !== target)

    if (wrong !== undefined) {
      throw new CloudError(
        `--${wrong.flag} applies only to ${wrong.on} processes, and this one is ${target}. Pass --type=${wrong.on} to change it.`,
      )
    }

    // Every flag counts as given, whichever type the process is now; the menu offers only what
    // the process's own type has, plus the type itself.
    const { fields: chosen, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      flagged.length > 0
        ? all
        : all.filter((field) => field.on === undefined || field.on === process.type),
      (field) => field.label,
    )

    for (const field of chosen) {
      const passed = given[field.flag]

      if (typeof passed === 'string') {
        ui.change(field.label, field.was === '' ? null : field.was, passed)
      }
    }

    await this.confirmUpdate(ui, 'background process', fromFlags)

    // Asked once, outside the form, so a rejection does not ask it again.
    let extra: Field[] | undefined

    const updated = await form.submit(async () => {
      const body: Body = {}
      const config: Config = {}
      const typeField = chosen.find((field) => field.key === 'type')
      const answered =
        typeField === undefined ? undefined : await ask(form, context, typeField, body, config)
      const type = answered === undefined ? process.type : String(answered)
      const changed = type !== process.type
      let changing = chosen.filter((field) => field !== typeField && fits(field, type))

      if (changed && type === 'custom' && !changing.some((field) => field.key === 'command')) {
        changing = [...changing, ...all.filter((field) => field.key === 'command')]
      }

      if (changed && type === 'worker' && this.isInteractive) {
        extra ??= await workerSettings(context, all, changing)
        changing = [...changing, ...extra]
      }

      for (const field of changing) {
        await ask(form, context, field, body, config)
      }

      if (changed) {
        body.type = type === 'custom' ? 'custom' : 'worker'
      }

      // A worker switched from custom keeps whatever settings it had stored; otherwise only the
      // settings actually touched are sent.
      const settings =
        type === 'worker' && changed ? { ...storedConfig(process), ...config } : config

      if (type === 'worker' && Object.keys(settings).length > 0) {
        body.config = settings
      }

      return ui.spin('Updating background process...', () => update(context, process.id, body))
    })

    this.respond(updated)

    ui.success(`Background process \`${updated.command}\` updated.`)
  }
}

const fits = (field: Field, type: string): boolean => field.on === undefined || field.on === type

/** Refused by name before anything is sent; the API would answer with a 422 naming `type`. */
function processType(raw: string): ProcessType {
  const type = oneOf(daemonTypeValues, raw)

  if (type === undefined) {
    throw new CloudError(`Unknown --type [${raw}]. Use one of: ${daemonTypeValues.join(', ')}.`)
  }

  return type
}

async function ask(
  form: ReturnType<BackgroundProcessUpdate['form']>,
  context: ResolverContext,
  field: Field,
  body: Body,
  config: Config,
): Promise<Value> {
  const value = await form.field<Value>(field.key, {
    flag: field.flag,
    prompt: (current) => field.ask(context, current),
    parse: (raw) => (raw === 'true' || raw === 'false' ? raw === 'true' : raw),
  })

  field.write(body, config, value)

  return value
}

/** A process turning into a worker may set any worker setting not already being asked for. */
async function workerSettings(
  context: ResolverContext,
  all: readonly Field[],
  changing: readonly Field[],
): Promise<Field[]> {
  const offered = all.filter((field) => field.on === 'worker' && !changing.includes(field))
  const picked = await context.ui.multiselect({
    label: 'Which worker settings do you want to set?',
    options: offered.map((field) => ({ value: field.key, label: field.label })),
    hint: 'Settings you leave out keep their defaults.',
  })

  return offered.filter((field) => picked.includes(field.key))
}

/** What a worker had under `config`, for a process that is turning back into one. */
function storedConfig(process: BackgroundProcess): Config {
  return Object.fromEntries(
    WORKER_FIELDS.map((setting) => [setting.name, process[setting.name]]).filter(
      ([, value]) => value !== null,
    ),
  ) as Config
}

function fieldsFor(process: BackgroundProcess): Field[] {
  const fields: Field[] = [
    {
      key: 'processes',
      flag: 'processes',
      label: 'Processes',
      was: String(process.processes),
      write: (body, _config, value) => {
        body.processes = Number(value)
      },
      ask: async (context, current) =>
        (await context.ui.number({
          label: 'Processes',
          required: true,
          defaultValue: current === undefined ? process.processes : Number(current),
          min: 1,
          max: 10,
        })) ?? process.processes,
    },
    {
      key: 'type',
      flag: 'type',
      label: 'Type',
      was: process.type,
      // Only reached once it is a known type: a flag is checked before anything is asked.
      write: () => {},
      ask: (context, current) =>
        context.ui.select({
          label: 'Type',
          options: TYPES,
          defaultValue: current === undefined ? process.type : String(current),
        }),
    },
    {
      key: 'command',
      flag: 'command',
      label: 'Command',
      on: 'custom',
      was: process.type === 'custom' ? process.command : '',
      write: (body, _config, value) => {
        body.command = String(value)
      },
      // A worker's command is Cloud's own `queue:work` line, which is no starting point.
      ask: (context, current) =>
        context.ui.text({
          label: 'Command',
          required: true,
          defaultValue:
            current === undefined
              ? process.type === 'custom'
                ? process.command
                : ''
              : String(current),
        }),
    },
  ]

  for (const setting of WORKER_FIELDS) {
    const was = process[setting.name]
    const hint = 'hint' in setting ? setting.hint : ''

    fields.push({
      key: `config.${setting.name}`,
      flag: setting.flag,
      label: setting.label,
      on: 'worker',
      was: was === null ? '' : String(was),
      write: (_body, config, value) => {
        if (setting.kind === 'boolean') {
          config.force = isTrue(value)

          return
        }

        if (setting.kind === 'number') {
          config[setting.name as 'tries' | 'backoff' | 'sleep' | 'rest' | 'timeout'] = Number(value)

          return
        }

        config[setting.name as 'connection' | 'queue'] = String(value)
      },
      ask: async (context, current) => {
        const value = current ?? (was === null ? '' : was)

        if (setting.kind === 'boolean') {
          return context.ui.confirm({
            label: 'Run in maintenance mode?',
            defaultValue: isTrue(value),
            hint,
          })
        }

        if (setting.kind === 'number') {
          const answer = await context.ui.number({
            label: setting.label,
            required: true,
            ...(value === '' ? {} : { defaultValue: Number(value) }),
            hint,
          })

          return answer === null ? '' : answer
        }

        return context.ui.text({
          label: setting.label,
          required: true,
          defaultValue: String(value),
          hint,
        })
      },
    })
  }

  return fields
}

async function update(
  context: ResolverContext,
  id: string,
  body: Body,
): Promise<BackgroundProcess> {
  await context.client.PATCH('/background-processes/{backgroundProcess}', {
    params: { path: { backgroundProcess: id } },
    body,
  })

  return resolveBackgroundProcess(context, id, { announce: false })
}
