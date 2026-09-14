import { Command, Flags } from '@oclif/core'
import type { CloudClient } from '../api/client.js'
import { createCloudClient } from '../api/client.js'
import type { AnyModel } from '../models/define-model.js'
import type { Form } from './form.js'
import { createForm } from './form.js'
import { resolveApiToken } from './token.js'
import type { Ui } from '../ui/headless.js'
import { ConfigStore } from './config-store.js'
import { CloudError, CommandExit } from './errors.js'
import { EXIT_CODES } from './exit-codes.js'
import { isInteractive, wantsJson } from './interactivity.js'
import { toJsonPayload, writeErrorJson, writeJson } from './json-output.js'

/**
 * oclif's JSON convention is inverted from ours — it emits `run()`'s return value, last,
 * pretty-printed and colourised — so `jsonEnabled` and `logJson` are overridden and commands
 * emit explicitly instead of returning a value.
 */
export abstract class CloudCommand extends Command {
  static override enableJsonFlag = true

  static override baseFlags = {
    fields: Flags.string({
      description:
        'Filter JSON output to specific fields (comma-separated, supports dot notation for nested fields)',
      helpGroup: 'GLOBAL',
    }),
    'show-sensitive': Flags.boolean({
      description:
        'Reveal sensitive values (e.g. environment variables, connection credentials) in JSON output (masked by default)',
      helpGroup: 'GLOBAL',
    }),
    'no-interaction': Flags.boolean({
      char: 'n',
      description: 'Do not ask any interactive questions',
      helpGroup: 'GLOBAL',
    }),
  }

  /**
   * Asks before something irreversible. The answer defaults to no, and a headless run has to say
   * `--force` outright rather than be assumed to mean yes.
   */
  protected async confirmDestructive(ui: Ui, message: string): Promise<void> {
    if (this.parsedFlags?.force === true) {
      return
    }

    if (!this.isInteractive) {
      throw new CloudError('Destructive operation requires --force flag in non-interactive mode.', {
        code: 'force_required',
      })
    }

    const confirmed = await ui.confirm({ label: message, defaultValue: false })

    if (!confirmed) {
      ui.error('Cancelled')

      throw new CommandExit(EXIT_CODES.failure)
    }
  }

  /**
   * "Update the cache?", before a flag-driven update is sent.
   *
   * Only asked when flags decided what changes: working through the multiselect and answering
   * each prompt is already a deliberate enough act, which is why the PHP skips it there too.
   */
  protected async confirmUpdate(ui: Ui, resource: string, fromFlags: boolean): Promise<void> {
    if (!fromFlags || !this.isInteractive || this.parsedFlags?.force === true) {
      return
    }

    if (!(await ui.confirm({ label: `Update the ${resource}?` }))) {
      ui.error('Cancelled')

      throw new CommandExit(EXIT_CODES.failure)
    }
  }

  static jsonModel?: AnyModel
  static jsonModelIsCollection = false

  protected configStore = new ConfigStore()

  /** Parse-independent on purpose: oclif calls this before `parse()` when rendering an error. */
  override jsonEnabled(): boolean {
    return wantsJson(this.argv)
  }

  get isInteractive(): boolean {
    return isInteractive(this.argv)
  }

  /** Neutralises oclif's automatic emit and its colourised format, which breaks `jq`. */
  override logJson(json: unknown): void {
    if (json === undefined) {
      return
    }

    writeJson(json)
  }

  /** `writeJsonIfWanted` — emits and continues, so a command can stream status transitions. */
  protected emitJson(data: unknown): void {
    if (!this.jsonEnabled()) {
      return
    }

    writeJson(toJsonPayload(this.maskForOutput(data)))
  }

  /** `outputJsonIfWanted` — applies `--fields`, emits, and exits successfully. */
  protected emitJsonAndExit(data: unknown): void {
    if (!this.jsonEnabled()) {
      return
    }

    const fields = this.parsedFlags?.fields
    const payload = toJsonPayload(this.maskForOutput(data))

    writeJson(payload, typeof data === 'string' ? undefined : fields)
    throw new CommandExit(EXIT_CODES.success)
  }

  /** Replaces the PHP's global `SensitiveValues::$reveal` static with an explicit parameter. */
  protected maskForOutput(data: unknown): unknown {
    const model = (this.constructor as typeof CloudCommand).jsonModel

    if (!model) {
      return data
    }

    const reveal = this.parsedFlags?.['show-sensitive'] === true

    return Array.isArray(data)
      ? data.map((item) => model.mask(item as never, reveal))
      : model.mask(data as never, reveal)
  }

  protected failAndExit(message: string, exitCode: number = EXIT_CODES.failure): never {
    throw new CloudError(message, { exitCode })
  }

  protected parsedFlags:
    | {
        fields?: string | undefined
        'show-sensitive'?: boolean | undefined
        /**
         * A boolean everywhere it means "skip the confirmation". `background-process:create`
         * spends the same name on a string — whether the worker runs in maintenance mode — and
         * every check here is `=== true`, so that one simply never skips anything.
         */
        force?: boolean | string | undefined
      }
    | undefined

  /**
   * No-ops on JSON runs, so a command can call `ui.intro(...)` unconditionally without leaking
   * chrome into machine output — and Ink is only imported when there is a human to render for.
   */
  protected async ui(): Promise<Ui> {
    if (this.jsonEnabled()) {
      const { headlessUi } = await import('../ui/headless.js')

      return headlessUi
    }

    return import('../ui/output.js')
  }

  /**
   * The command's inputs plus the loop that runs it again when the API rejects one. Built once
   * per run: the fields it holds are what make a second attempt ask only for what was wrong.
   */
  protected form(
    ui: Ui,
    input: { flags: Record<string, unknown>; args?: Record<string, unknown> },
  ): Form {
    return createForm({
      flags: input.flags,
      args: input.args ?? {},
      interactive: this.isInteractive,
      wantsJson: this.jsonEnabled(),
      ui,
    })
  }

  /**
   * Confirm, do it, say so. Every delete command is this, and the two strings differ per command
   * because the PHP's do — some end the success line with a full stop and some do not.
   */
  protected async destroy(
    ui: Ui,
    options: { confirm: string; spinner: string; json: string; done: string },
    work: () => Promise<void>,
  ): Promise<void> {
    await this.confirmDestructive(ui, options.confirm)
    await ui.spin(options.spinner, work)

    this.emitJsonAndExit(options.json)

    ui.success(options.done)
    ui.outro()
  }

  /**
   * Which fields an update touches: the flags decide, and when none were passed a multiselect
   * asks. Picking nothing is an error, as it is in the PHP — the prompt itself has no `required`.
   *
   * `fromFlags` is what `confirmUpdate` needs: it says nobody has been asked anything yet.
   */
  protected async fieldsToChange<T extends { key: string; flag?: string | undefined }>(
    ui: Ui,
    flags: Record<string, unknown>,
    fields: readonly T[],
    label: (field: T) => string,
  ): Promise<{ fields: T[]; fromFlags: boolean }> {
    const flagFor = (field: T): string => field.flag ?? field.key.replaceAll('_', '-')
    const passed = fields.filter((field) => flags[flagFor(field)])

    if (passed.length > 0) {
      return { fields: [...passed], fromFlags: true }
    }

    if (!this.isInteractive) {
      this.failAndExit('No fields to update. Provide at least one option.')
    }

    const chosen = await ui.multiselect({
      label: 'What do you want to update?',
      options: fields.map((field) => ({ value: field.key, label: label(field) })),
    })

    if (chosen.length === 0) {
      this.failAndExit('No fields to update. Select at least one option.')
    }

    return { fields: fields.filter((field) => chosen.includes(field.key)), fromFlags: false }
  }

  /** Old value then new, before anything is sent. Port of `BaseCommand::reportChange`. */
  protected reportChange(ui: Ui, label: string, was: string | null, now: string): void {
    ui.dataList([[label, [[`${was ?? '—'} →`, now]]]])
  }

  private connected: CloudClient | undefined

  /**
   * The API client for this run, built once.
   *
   * Choosing the token is choosing the organisation, and with several stored that means asking —
   * so this needs the UI and has to be awaited. Pass the `ui` the command already has; later
   * calls reuse what the first one resolved.
   */
  protected async client(
    ui: Ui,
    options: { organization?: string | undefined; ignoreLocalConfig?: boolean } = {},
  ): Promise<CloudClient> {
    if (this.connected !== undefined) {
      return this.connected
    }

    const token = await resolveApiToken({
      config: this.configStore,
      ui,
      interactive: this.isInteractive,
      ...(options.organization === undefined ? {} : { organization: options.organization }),
      ...(options.ignoreLocalConfig === true ? { ignoreLocalConfig: true } : {}),
    })

    this.connected = createCloudClient({ token })

    return this.connected
  }

  override async catch(error: unknown): Promise<never> {
    if (error instanceof CommandExit) {
      return this.exit(error.exitCode) as never
    }

    if (error instanceof CloudError) {
      if (this.jsonEnabled()) {
        writeErrorJson({
          message: error.message,
          code: error.code,
          ...(error.fields ? { fields: error.fields } : {}),
        })

        return this.exit(error.exitCode) as never
      }
      // Rendering for humans arrives with the UI layer; until then oclif's renderer is fine.
      throw error
    }

    if (this.jsonEnabled()) {
      writeErrorJson({
        message: error instanceof Error ? error.message : String(error),
        code: 'command_failed',
      })

      return this.exit(EXIT_CODES.failure) as never
    }

    throw error
  }
}
