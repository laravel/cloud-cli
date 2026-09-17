import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { RequestBody } from '../../api/requests.js'
import { artisanSuggestions, localArtisanCommands } from '../../core/artisan.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { EXIT_CODES } from '../../core/exit-codes.js'
import { duration } from '../../core/format.js'
import type { Form } from '../../core/form.js'
import { fetchCommand, fetchCommands } from '../../core/resolve-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { ResolverContext } from '../../core/resolvers.js'
import {
  CommandModel,
  commandIsFinished,
  commandSeconds,
  commandStatusLabel,
  commandSucceeded,
} from '../../models/command.js'
import type { Command, Environment } from '../../models/types.js'

/**
 * How often the elapsed clock is redrawn, and how often the API is asked. Split for the reason
 * `deploy` splits them: a clock showing whole seconds ticks once a second, and a status does not
 * move faster than a few.
 */
const TICK = 1000
const POLL = TICK * 3

/** What the prompt opens on, and the only prefix the suggestions understand. */
const ARTISAN = 'php artisan '

/** How many previous commands `--history` offers. */
const HISTORY = 10

export default class CommandRun extends CloudCommand {
  static override description = 'Run a command on an environment'

  static override aliases = ['cmd:run']

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = [
    '<%= config.bin %> command:run',
    '<%= config.bin %> command:run --cmd="php artisan migrate --force"',
    '<%= config.bin %> command:run --history',
  ]

  static override flags = {
    cmd: Flags.string({ description: 'The command to run' }),
    history: Flags.boolean({ description: 'Select a command from recent history' }),
    'no-monitor': Flags.boolean({ description: 'Do not monitor the command in real-time' }),
    'copy-output': Flags.boolean({ description: 'Copy the output to the clipboard' }),
  }

  static override jsonModel = CommandModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CommandRun)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Running Command')

    const client = await this.client(ui)
    const context: ResolverContext = { client, ui, interactive: this.isInteractive }
    const environment = await resolveEnvironment(context, args.environment)
    const form = this.form(ui, { flags, args })

    const started = await form.submit(() =>
      this.start(context, form, environment, flags.history === true),
    )

    if (flags['no-monitor'] === true) {
      this.emitJsonAndExit(started)

      ui.success(`Command \`${started.id}\` started.`)

      return
    }

    const command = await this.watch(context, started)
    const succeeded = commandSucceeded(command)
    const exitCode = succeeded ? EXIT_CODES.success : EXIT_CODES.failure

    // Before the emit, not after it. The PHP copies below its own `outputJsonIfWanted`, which
    // exits — so `--copy-output` has never done anything on a headless run.
    const copied = flags['copy-output'] === true && (await copyOutput(command.output ?? ''))

    this.emitJsonAndExit(command, exitCode)

    ui.callout(
      succeeded ? 'Command succeeded' : 'Command failed',
      [
        `\`${command.code}\``,
        finishedIn(command),
        ...(command.output === null || command.output === '' ? [] : [command.output]),
        ...(command.failureReason === null ? [] : [command.failureReason]),
      ],
      { type: succeeded ? 'success' : 'error', info: command.id },
    )

    if (copied) {
      ui.success('Output copied to clipboard.')
    }

    if (!succeeded) {
      this.exit(exitCode)
    }
  }

  /** Asks what to run, then runs it. Inside `form.submit`, so a 422 asks again. */
  protected async start(
    context: ResolverContext,
    form: Form,
    environment: Environment,
    history: boolean,
  ): Promise<Command> {
    const { ui } = context

    // Reading them boots the local framework, so it goes under a spinner like anything else that
    // costs time — and only when there is someone to offer them to.
    const artisan = context.interactive
      ? await ui.spin('Reading local Artisan commands...', () =>
          localArtisanCommands(environment.application),
        )
      : null

    const code = await form.field<string>('command', {
      flag: 'cmd',
      prompt: async (current) =>
        ui.autocomplete({
          label: 'Command',
          defaultValue: current ?? (await this.openingValue(context, environment, history)),
          options: artisan === null ? [] : (value) => artisanSuggestions(value, artisan),
          required: true,
        }),
    })

    return ui.spin('Starting command...', () => start(context.client, environment.id, code))
  }

  /**
   * What the prompt is pre-filled with. `--history` turns that into a pick from what has been run
   * here before — a pick rather than the answer, because the whole point is editing it.
   */
  protected async openingValue(
    context: ResolverContext,
    environment: Environment,
    history: boolean,
  ): Promise<string> {
    if (!history) {
      return ARTISAN
    }

    const recent = await context.ui.spin('Loading command history...', () =>
      fetchCommands(context, environment.id),
    )

    const unique = [...new Set(recent.map((command) => command.code))]
      .filter((code) => code !== '')
      .slice(0, HISTORY)

    if (unique.length === 0) {
      return ARTISAN
    }

    return context.ui.select({
      label: 'Command history',
      options: unique.map((code) => ({ value: code, label: code })),
      hint: 'You will be able to edit the command in the next step',
    })
  }

  /**
   * Polls until the command stops, drawing the elapsed time and the status as it goes.
   *
   * One implementation for both paths: `task` hands a headless run a no-op logger, so what a CI
   * job sees is the line-per-status-change stream and nothing else.
   */
  protected async watch(context: ResolverContext, started: Command): Promise<Command> {
    let latest = started
    let announced = ''

    await context.ui.task({ label: `Running ${started.code}` }, async (log) => {
      let sincePoll = POLL
      let running = true

      while (running) {
        if (sincePoll >= POLL) {
          latest = (await fetchCommand(context, latest.id)) ?? latest
          sincePoll = 0
        }

        const label = commandStatusLabel(latest.status)

        log.status(`${duration(commandSeconds(latest))} ${label}`)

        if (announced !== label) {
          announced = label

          this.emitJson({ command_id: latest.id, status: latest.status, message: label })
        }

        running = !commandIsFinished(latest)

        if (running) {
          await sleep(TICK)
          sincePoll += TICK
        }
      }
    })

    return latest
  }
}

function finishedIn(command: Command): string {
  const took = `Finished in ${duration(commandSeconds(command))}`

  return command.exitCode === null ? `${took}.` : `${took} with exit code ${command.exitCode}.`
}

async function copyOutput(output: string): Promise<boolean> {
  // Lazily imported: it shells out through execa, which a run without the flag should not pay for.
  const { copyToClipboard } = await import('../../core/clipboard.js')

  return copyToClipboard(output)
}

async function start(client: CloudClient, environmentId: string, code: string): Promise<Command> {
  const body: RequestBody<'/environments/{environment}/commands', 'post'> = { command: code }

  const { data } = await client.POST('/environments/{environment}/commands', {
    params: { path: { environment: environmentId } },
    body,
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the command it started.')
  }

  return CommandModel.fromResource(data.data)
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
