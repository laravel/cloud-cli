import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { RequestBody } from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli, booleanFlag, isTrue } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import type { Form, FormErrors } from '@laravel/baton/core'
import { commandSuggestions, localCommands } from '../../core/local-commands.js'
import { memoize } from '../../core/memoize.js'
import { fetchEnvironment } from '../../core/resolve-environment.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { runsLaravel } from '../../models/environment.js'
import { BackgroundProcessModel } from '../../models/background-process.js'
import type { BackgroundProcess } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

/**
 * A worker's settings all have flag defaults, and those defaults are shown before anyone is asked
 * whether they want to change them — so the common case is one question, not eight.
 */
type WorkerSetting = {
  key: string
  label: string
  /** How it is asked for; the flag default is what it opens on. */
  prompt: string
  kind: 'text' | 'number' | 'boolean'
  hint?: string
}

const WORKER_SETTINGS: readonly WorkerSetting[] = [
  { key: 'connection', label: 'Connection', prompt: 'Connection', kind: 'text' },
  {
    key: 'queue',
    label: 'Queue',
    prompt: 'Queue',
    kind: 'text',
    hint: 'Comma-separated for multiple queues',
  },
  {
    key: 'tries',
    label: 'Tries',
    prompt: 'Tries',
    kind: 'number',
    hint: 'Number of times a job should be attempted',
  },
  {
    key: 'backoff',
    label: 'Backoff',
    prompt: 'Backoff',
    kind: 'number',
    hint: 'Number of seconds to wait before retrying a failed job.',
  },
  {
    key: 'sleep',
    label: 'Sleep',
    prompt: 'Sleep',
    kind: 'number',
    hint: 'Number of seconds to sleep when no jobs are available',
  },
  {
    key: 'rest',
    label: 'Rest',
    prompt: 'Rest',
    kind: 'number',
    hint: 'Number of seconds to rest between jobs',
  },
  {
    key: 'timeout',
    label: 'Timeout',
    prompt: 'Timeout',
    kind: 'number',
    hint: 'Number of seconds a job can run before timing out',
  },
  {
    key: 'force',
    label: 'Force to run in maintenance mode',
    prompt: 'Run in maintenance mode?',
    kind: 'boolean',
    hint: 'Force the worker to run even in maintenance mode',
  },
]

/** The order the API wants them in, which is not the order they are asked for. */
const CONFIG_ORDER = [
  'queue',
  'connection',
  'tries',
  'backoff',
  'sleep',
  'rest',
  'timeout',
  'force',
] as const

/** Every worker setting has a flag, and every one of those flags has a default. */
type Flags = Record<string, string | undefined>

type Body = RequestBody<'/instances/{instance}/background-processes', 'post'>

const PROCESS_TYPES: NonNullable<Body['type']>[] = ['worker', 'custom']

export default class BackgroundProcessCreate extends CloudCommand {
  static override description = 'Create a new background process'

  static override aliases = ['process:create']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = cli(
    'background-process:create',
    'background-process:create --type=worker --queue=emails',
    'background-process:create --type=custom --command="bundle exec sidekiq"',
  )

  static override flags = {
    type: Flags.string({ description: 'Process type: worker (a Laravel queue worker) or custom' }),
    command: Flags.string({ description: 'The command to run (only for custom processes)' }),
    connection: Flags.string({
      description: 'Queue connection (worker only)',
      default: 'database',
    }),
    queue: Flags.string({
      description: 'Queue name(s), comma-separated (worker only)',
      default: 'default',
    }),
    backoff: Flags.string({ description: 'Seconds before retry (worker only)', default: '30' }),
    sleep: Flags.string({
      description: 'Seconds to sleep when no jobs (worker only)',
      default: '10',
    }),
    rest: Flags.string({ description: 'Seconds to rest between jobs (worker only)', default: '0' }),
    timeout: Flags.string({ description: 'Job timeout in seconds (worker only)', default: '60' }),
    tries: Flags.string({ description: 'Number of job attempts (worker only)', default: '1' }),
    force: booleanFlag({
      description:
        'Keep processing jobs while the application is in maintenance mode (worker only)',
      default: 'false',
    }),
    processes: Flags.string({ description: 'Number of processes (1-10)', default: '1' }),
  }

  static override jsonModel = BackgroundProcessModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessCreate)
    const { ui, client, context } = await this.begin('Create Background Process', flags)
    const form = this.form(ui, { flags, args })
    const given: Flags = {
      connection: flags.connection,
      queue: flags.queue,
      tries: flags.tries,
      backoff: flags.backoff,
      sleep: flags.sleep,
      rest: flags.rest,
      timeout: flags.timeout,
      force: flags.force,
    }

    const instance = await resolveInstance(context, args.instance)

    // An instance carries its environment but not the application, and only the application can
    // say whether this checkout is its own. Memoized so a rejected command does not fetch again.
    const local = memoize(() =>
      ui.spin('Reading local commands...', async () => {
        const environment =
          instance.environmentId === null
            ? null
            : await fetchEnvironment(context, instance.environmentId)

        return localCommands(environment?.application ?? null)
      }),
    )

    const process = await form.submit(async (errors) => {
      // A worker runs Laravel's `queue:work`, so on any other stack there is nothing to choose.
      const chosenType = await form.field<string>('type', {
        prompt: async (current) =>
          runsLaravel(instance.environment)
            ? ui.select({
                label: 'Process type',
                options: [
                  { value: 'worker', label: 'Laravel queue worker' },
                  { value: 'custom', label: 'Custom' },
                ],
                defaultValue: current ?? 'worker',
              })
            : 'custom',
      })

      const type = oneOf(PROCESS_TYPES, chosenType)

      if (type === undefined) {
        throw new CloudError(
          `Unknown process type [${chosenType}]. Use one of: ${PROCESS_TYPES.join(', ')}.`,
        )
      }

      const command =
        type === 'custom'
          ? await form.field<string>('command', {
              prompt: async (current) => {
                const commands = await local()

                // Empty when the checkout cannot say, for `command:run`'s reason: a wrong prefix
                // has to be noticed and deleted.
                return ui.autocomplete({
                  label: 'Command',
                  defaultValue: current ?? commands?.prefix ?? '',
                  options: commands === null ? [] : (value) => commandSuggestions(value, commands),
                  required: true,
                })
              },
            })
          : undefined

      if (type !== 'custom' && (await this.wantsToEditDefaults(ui, given, errors))) {
        await askWorkerSettings(ui, form, given)
      }

      const processes = await form.field<number>('processes', {
        prompt: async (current) =>
          (await ui.number({
            label: 'Number of processes',
            defaultValue: current ?? 1,
            required: true,
            min: 1,
            max: 10,
          })) ?? 1,
        fallback: () => 1,
        parse: Number,
      })

      const config = type === 'worker' ? workerConfig(form, given) : undefined

      return ui.spin('Creating background process...', () =>
        createProcess(client, instance.id, {
          type,
          processes,
          ...(command === undefined ? {} : { command }),
          ...(config === undefined ? {} : { config }),
        }),
      )
    })

    this.respond(process)

    ui.success(`Background process \`${process.command}\` created.`)
  }

  /** The defaults are shown, then offered. A rejected setting skips the offer and goes straight in. */
  private async wantsToEditDefaults(ui: Ui, given: Flags, errors: FormErrors): Promise<boolean> {
    if (!this.isInteractive) {
      return false
    }

    if (WORKER_SETTINGS.some((setting) => errors.has(`config.${setting.key}`))) {
      return true
    }

    ui.details(
      WORKER_SETTINGS.map((setting) => ({
        label: setting.label,
        value:
          setting.key === 'force'
            ? isForced(given.force)
              ? 'Yes'
              : 'No'
            : (given[setting.key] ?? ''),
      })),
    )

    return ui.confirm({
      label: 'Edit the above worker defaults?',
      defaultValue: false,
    })
  }
}

const isForced = (value: unknown): boolean => isTrue(value)

async function askWorkerSettings(ui: Ui, form: Form, given: Flags): Promise<void> {
  for (const setting of WORKER_SETTINGS) {
    const fallback = given[setting.key] ?? ''

    await form.field<string>(`config.${setting.key}`, {
      flag: setting.key,
      // The flag carries the default, not the answer: that is what is being offered for editing.
      flagIsDefault: true,
      prompt: async (current) => {
        const value = current ?? fallback
        const hint = setting.hint ?? ''

        if (setting.kind === 'boolean') {
          return String(
            await ui.confirm({
              label: setting.prompt,
              defaultValue: isForced(value),
              hint,
            }),
          )
        }

        if (setting.kind === 'number') {
          const answer = await ui.number({
            label: setting.prompt,
            ...(value === '' ? {} : { defaultValue: Number(value) }),
            required: true,
            hint,
          })

          return answer === null ? '' : String(answer)
        }

        return ui.text({
          label: setting.prompt,
          defaultValue: value,
          required: true,
          hint,
        })
      },
      fallback: () => fallback,
    })
  }
}

const KINDS = new Map(WORKER_SETTINGS.map((setting) => [setting.key, setting.kind]))

/**
 * Whatever was asked for, with the flag defaults standing in for everything that was not.
 *
 * Each value goes in as the type the setting is, because `config` is a free-form JSON column: the
 * API's `integer` rule accepts `"3"` and stores the string, and anything reading it back then has
 * to guess. `background-process:update` already sent numbers; this sent strings, so a worker's
 * settings depended on which command last touched it.
 *
 * An empty numeric setting stays empty rather than becoming `Number('')`, which is 0 — a real
 * value, and not the one nobody typed.
 */
function workerConfig(form: Form, given: Flags): Record<string, string | number | boolean> {
  const config: Record<string, string | number | boolean> = {}

  for (const key of CONFIG_ORDER) {
    const answered = form.value(`config.${key}`)
    const value = typeof answered === 'string' ? answered : (given[key] ?? '')

    if (KINDS.get(key) === 'boolean') {
      config[key] = isForced(value)

      continue
    }

    config[key] = KINDS.get(key) === 'number' && value !== '' ? Number(value) : value
  }

  return config
}

async function createProcess(
  client: CloudClient,
  instanceId: string,
  body: Body,
): Promise<BackgroundProcess> {
  const { data } = await client.POST('/instances/{instance}/background-processes', {
    params: { path: { instance: instanceId } },
    body,
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created background process.')
  }

  return BackgroundProcessModel.fromResource(data.data)
}
