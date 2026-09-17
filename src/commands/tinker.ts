import { Args, Flags } from '@oclif/core'
import { CloudApiError } from '../api/errors.js'
import type { CloudClient } from '../api/client.js'
import { CloudCommand } from '../core/cloud-command.js'
import {
  canonicalEditor,
  EDITOR_NAMES,
  editorHref,
  editorFromEnvironment,
} from '../core/editors.js'
import { CloudError } from '../core/errors.js'
import { EXIT_CODES } from '../core/exit-codes.js'
import { duration } from '../core/format.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import type { ResolverContext } from '../core/resolvers.js'
import { CodeExecutionModel, fromResource } from '../models/code-execution.js'
import { commandStatusLabel, statusIsFinished } from '../models/command.js'
import type { CodeExecution, Environment } from '../models/types.js'

/** How often the execution is asked about. The PHP's two seconds. */
const POLL_MS = 2000

/** The clock under the label ticks every second; the API is asked every other tick. */
const TICK_MS = 1000

const STARTER = '<?php \n\n'

/** A named editor, or whichever one the environment already names. */
type EditorChoice = 'environment' | { name: string }

/**
 * Turns a bare `--editor` into `--editor=`, so it parses as "no value" rather than as an error.
 *
 * oclif has no optional-valued flag: a string flag with nothing after it is rejected before the
 * command sees it, and with something after it swallows whatever that was. The PHP's `{--editor=}`
 * is optional-valued, and bare `--editor` is what people type — so the one unambiguous case is
 * rewritten here, and only that one. `--editor` followed by anything that is not another flag is
 * left alone, because `--editor code` is a value and taking it for a bare flag would silently
 * ignore what was asked for.
 */
export const valuelessEditor = (argv: readonly string[]): string[] =>
  argv.map((token, index) => {
    const next = argv[index + 1]

    return token === '--editor' && (next === undefined || next.startsWith('-'))
      ? '--editor='
      : token
  })

export default class Tinker extends CloudCommand {
  static override description = 'Tinker in your Laravel Cloud environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> tinker',
    '<%= config.bin %> tinker --editor',
    '<%= config.bin %> tinker --editor=phpstorm',
    '<%= config.bin %> tinker --code="User::count()" --json',
  ]

  static override flags = {
    code: Flags.string({ description: 'The code to execute' }),
    editor: Flags.string({
      description: 'Run the code every time you save it. With no editor named, VISUAL or EDITOR',
    }),
    timeout: Flags.integer({
      description: 'Maximum seconds to wait for output',
      default: 60,
    }),
  }

  static override jsonModel = CodeExecutionModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Tinker, valuelessEditor(this.argv))

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Tinker')

    const client = await this.client(ui)
    const context: ResolverContext = { client, ui, interactive: this.isInteractive }
    const environment = await resolveEnvironment(context, args.environment)

    // `--code` takes the one-shot path even in a terminal, the way the PHP does: you asked for a
    // snippet to be run, not for a session.
    if (!this.isInteractive || flags.code !== undefined) {
      return this.once(context, environment, flags.code, flags.timeout)
    }

    const editor: EditorChoice | null =
      flags.editor === undefined
        ? null
        : flags.editor === ''
          ? 'environment'
          : { name: flags.editor }

    await this.session(context, environment, flags.timeout, editor)
  }

  /** One snippet, run and reported. The whole of the headless surface. */
  protected async once(
    context: ResolverContext,
    environment: Environment,
    code: string | undefined,
    timeout: number,
  ): Promise<void> {
    if (code === undefined) {
      this.failAndExit('The --code option is required in non-interactive mode.')
    }

    const started = await context.ui.spin('Running...', () =>
      execute(context.client, environment.id, code),
    )

    const finished = await this.await(context, started, timeout)
    const failed = finished.failureReason !== null || (finished.exitCode ?? 0) !== 0

    this.emitJsonAndExit(finished, failed ? EXIT_CODES.failure : EXIT_CODES.success)

    this.show(context, finished)

    if (failed) {
      this.exit(EXIT_CODES.failure)
    }
  }

  /**
   * Snippet after snippet until you stop, either through a textarea or through your own editor.
   *
   * A rejected snippet is reported and the loop goes on. That is the whole point of a session:
   * being told the code was invalid and being handed straight back to it beats being returned to
   * the shell.
   */
  protected async session(
    context: ResolverContext,
    environment: Environment,
    timeout: number,
    editor: EditorChoice | null,
  ): Promise<void> {
    const { ui } = context
    const href = editor === null ? null : await this.editorHref(context, editor)

    let file: string | null = null
    let modified = 0

    if (href !== null) {
      const { createTinkerFile, modifiedAt, STARTER_LINE } = await import('../core/tinker-file.js')
      const { editorUrl } = await import('../core/editors.js')
      const { openUrl } = await import('../core/open.js')

      file = await createTinkerFile()
      modified = (await modifiedAt(file)) ?? 0

      await openUrl(editorUrl(href, file, STARTER_LINE))

      ui.info('Every time you save the file, the code will be executed.')
    }

    for (;;) {
      const code =
        file === null
          ? await ui.textarea({
              label: 'Code',
              defaultValue: STARTER,
              rows: 10,
              placeholder: 'Type your code here...',
              required: true,
            })
          : await this.fromFile(context, file, modified)

      if (code === null) {
        return
      }

      if (code.trim() === '' || code.trim() === '<?php') {
        continue
      }

      if (file !== null) {
        const { modifiedAt } = await import('../core/tinker-file.js')

        modified = (await modifiedAt(file)) ?? modified

        ui.codeBlock(code)
      }

      const started = await this.start(context, environment, code)

      if (started === null) {
        continue
      }

      const finished = await this.await(context, started, timeout).catch((error: unknown) => {
        ui.error(error instanceof Error ? error.message : String(error))

        return null
      })

      if (finished !== null) {
        this.show(context, finished)
      }
    }
  }

  /** Null when the API refused the snippet, which in a session is a message rather than an end. */
  protected async start(
    context: ResolverContext,
    environment: Environment,
    code: string,
  ): Promise<CodeExecution | null> {
    try {
      return await context.ui.spin('Running...', () =>
        execute(context.client, environment.id, code),
      )
    } catch (error) {
      if (!(error instanceof CloudApiError)) {
        throw error
      }

      for (const line of refusals(error)) {
        context.ui.error(line)
      }

      return null
    }
  }

  /** Null when the file was closed or deleted, which ends the session. */
  protected async fromFile(
    context: ResolverContext,
    file: string,
    since: number,
  ): Promise<string | null> {
    const { waitForSave } = await import('../core/tinker-file.js')

    const saved = await context.ui.spin('Waiting for file to be saved...', () =>
      waitForSave(file, since),
    )

    if (saved.state === 'saved') {
      return saved.code
    }

    if (saved.state === 'gone') {
      context.ui.warning('File no longer exists.')
    } else {
      context.ui.success('File closed, exiting tinker session.')
    }

    return null
  }

  /**
   * Polls until there is something to show.
   *
   * **It also stops when the execution is finished**, which the PHP does not: it waits for
   * `output` to stop being null, and `output()` is null until the log file exists — so a snippet
   * that finished having printed nothing is waited on until the timeout runs out. Either ending
   * is an ending.
   */
  protected async await(
    context: ResolverContext,
    started: CodeExecution,
    timeout: number,
  ): Promise<CodeExecution> {
    let latest = started
    let announced = ''
    let waited = 0

    await context.ui.task({ label: 'Waiting for output' }, async (log) => {
      let sincePoll = POLL_MS

      for (;;) {
        if (sincePoll >= POLL_MS) {
          latest = await fetchExecution(context.client, latest.id, latest.code)
          sincePoll = 0
        }

        const label = commandStatusLabel(latest.status)

        log.status(`${duration(waited / 1000)} ${label}`)

        if (announced !== label) {
          announced = label

          this.emitJson({
            code_execution_id: latest.id,
            status: latest.status,
            message: label,
          })
        }

        if (latest.output !== null || statusIsFinished(latest.status)) {
          return
        }

        if (waited >= timeout * 1000) {
          throw new CloudError('Code execution timed out.')
        }

        await sleep(TICK_MS)
        waited += TICK_MS
        sincePoll += TICK_MS
      }
    })

    return latest
  }

  /** What a finished execution has to say: a failure, a bad exit code, or the output. */
  protected show(context: ResolverContext, execution: CodeExecution): void {
    const { ui } = context

    if (execution.failureReason !== null) {
      ui.error(execution.failureReason)

      return
    }

    if (execution.exitCode !== null && execution.exitCode !== 0) {
      ui.error(`Code execution failed (exit code: ${execution.exitCode}).`)
    }

    if (execution.output !== null && execution.output !== '') {
      ui.codeBlock(execution.output, 'result')
    }
  }

  /**
   * Which editor to open.
   *
   * With no editor named, whichever one the environment already names — `VISUAL`, then `EDITOR`,
   * then a picker. That is what a bare `--editor` means everywhere else, so it is what it means
   * here.
   */
  protected async editorHref(context: ResolverContext, editor: EditorChoice): Promise<string> {
    if (editor !== 'environment') {
      return editorHref(editor.name)
    }

    const named = editorFromEnvironment()

    if (named !== undefined) {
      return editorHref(named)
    }

    context.ui.warning(
      'Neither VISUAL nor EDITOR is set. Name one with `--editor=code` to skip this next time.',
    )

    const chosen = await context.ui.select({
      label: 'Editor',
      options: EDITOR_NAMES.map((name) => ({ value: name, label: name })),
    })

    return editorHref(canonicalEditor(chosen))
  }
}

/** `code: [...]` and `global: [...]`, each field's messages on a line of its own. */
function refusals(error: CloudApiError): string[] {
  const fields = error.fields ?? {}
  const lines = Object.entries(fields).map(
    ([field, messages]) => `${title(field)}: ${messages.join(', ')}`,
  )

  return lines.length > 0 ? lines : [error.message]
}

const title = (field: string): string =>
  field
    .replaceAll('_', ' ')
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')

async function execute(
  client: CloudClient,
  environmentId: string,
  code: string,
): Promise<CodeExecution> {
  const { data } = await client.POST('/environments/{environment}/code-executions', {
    params: { path: { environment: environmentId } },
    body: { code },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the code execution it started.')
  }

  return fromResource(data.data, code)
}

async function fetchExecution(
  client: CloudClient,
  id: string,
  code: string,
): Promise<CodeExecution> {
  const { data } = await client.GET('/code-executions/{codeExecution}', {
    params: { path: { codeExecution: id } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the code execution.')
  }

  return fromResource(data.data, code)
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
