import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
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

export default class BackgroundProcessUpdate extends CloudCommand {
  static override description = 'Update a background process'

  static override aliases = ['process:update']

  static override args = {
    process: Args.string({ description: 'The background process ID' }),
  }

  static override examples = [
    '<%= config.bin %> background-process:update',
    '<%= config.bin %> background-process:update --processes=3',
  ]

  static override flags = {
    type: Flags.string({ description: 'Process type (worker|custom)' }),
    command: Flags.string({ description: 'The command to run (custom type only)' }),
    processes: Flags.string({ description: 'Number of processes (1-10)' }),
    connection: Flags.string({ description: 'Queue connection (worker only)' }),
    queue: Flags.string({ description: 'Queue name(s), comma-separated (worker only)' }),
    tries: Flags.string({ description: 'Number of job attempts (worker only)' }),
    backoff: Flags.string({ description: 'Seconds before retry (worker only)' }),
    sleep: Flags.string({ description: 'Seconds to sleep when no jobs (worker only)' }),
    rest: Flags.string({ description: 'Seconds to rest between jobs (worker only)' }),
    timeout: Flags.string({ description: 'Job timeout in seconds (worker only)' }),
    'run-in-maintenance': Flags.string({ description: 'Run in maintenance mode (worker only)' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = BackgroundProcessModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating Background Process')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const process = await resolveBackgroundProcess(context, args.process)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      fieldsFor(process),
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag]

      if (typeof passed === 'string') {
        this.reportChange(ui, field.label, field.was === '' ? null : field.was, passed)
      }
    }

    await this.confirmUpdate(ui, 'background process', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}
      const config: Config = {}

      for (const field of changing) {
        const value = await form.field<Value>(field.key, {
          flag: field.flag,
          prompt: (current) => field.ask(context, current),
          parse: (raw) => (raw === 'true' || raw === 'false' ? raw === 'true' : raw),
        })

        field.write(body, config, value)
      }

      // Only a worker has a config, and only the settings actually touched are sent.
      if (process.type === 'worker' && Object.keys(config).length > 0) {
        body.config = config
      }

      return ui.spin('Updating background process...', () => update(context, process.id, body))
    })

    this.emitJsonAndExit(updated)

    ui.success(`Background process updated: ${updated.id}`)
    ui.outro()
  }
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
  ]

  if (process.type === 'custom') {
    fields.push({
      key: 'command',
      flag: 'command',
      label: 'Command',
      was: process.command,
      write: (body, _config, value) => {
        body.command = String(value)
      },
      ask: (context, current) =>
        context.ui.text({
          label: 'Command',
          required: true,
          defaultValue: current === undefined ? process.command : String(current),
        }),
    })

    return fields
  }

  if (process.type !== 'worker') {
    return fields
  }

  for (const setting of WORKER_FIELDS) {
    const was = process[setting.name]
    const hint = 'hint' in setting ? setting.hint : ''

    fields.push({
      key: `config.${setting.name}`,
      flag: setting.flag,
      label: setting.label,
      was: was === null ? '' : String(was),
      write: (_body, config, value) => {
        if (setting.kind === 'boolean') {
          config.force = value === true || value === 'true' || value === '1'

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
            defaultValue: value === true || value === 'true' || value === '1',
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
