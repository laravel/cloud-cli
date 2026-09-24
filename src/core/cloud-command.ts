import { Command, Flags } from '@oclif/core'
import { ExitError } from '@oclif/core/errors'
import type { CloudClient } from '../api/client.js'
import { createCloudClient } from '../api/client.js'
import type { AnyModel } from '../models/define-model.js'
import type { Form } from './form.js'
import type { ResolverContext } from './resolvers.js'
import type { Page } from '../api/pages.js'
import type { Columns } from './resolve.js'
import { createForm } from './form.js'
import { resolveApiToken } from './token.js'
import type { Ui } from '../ui/headless.js'
import { sendsTokenInCleartext } from './cloud.js'
import { ConfigStore } from './config-store.js'
import { CloudError, CommandExit } from './errors.js'
import { EXIT_CODES } from './exit-codes.js'
import { isInteractive, wantsJson } from './interactivity.js'
import { toJsonPayload, writeErrorJson, writeJson, writeWarningJson } from './json-output.js'
import { limitFrom, truncatedMessage } from './list-flags.js'
import { feedFor, listing, type Listing } from './listing.js'

/**
 * oclif's JSON convention is inverted from ours — it emits `run()`'s return value, last,
 * pretty-printed and colorized — so `jsonEnabled` and `logJson` are overridden and commands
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
      ui.error('Canceled.')

      throw new CommandExit(EXIT_CODES.failure)
    }
  }

  /**
   * "Update the cache?", before a flag-driven update is sent.
   *
   * Only asked when flags decided what changes: working through the multiselect and answering
   * each prompt is already deliberate enough.
   */
  protected async confirmUpdate(ui: Ui, resource: string, fromFlags: boolean): Promise<void> {
    if (!fromFlags || !this.isInteractive || this.parsedFlags?.force === true) {
      return
    }

    if (!(await ui.confirm({ label: `Update the ${resource}?` }))) {
      ui.error('Canceled.')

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

  /** Neutralises oclif's automatic emit and its colorized format, which breaks `jq`. */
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

  /**
   * `outputJsonIfWanted` — applies `--fields`, emits, and exits.
   *
   * The exit code is a parameter because a command can finish cleanly while what it *ran* did
   * not: `command:run` emits the command it watched and then exits with its outcome. Everything
   * else leaves it alone and succeeds.
   */
  protected emitJsonAndExit(data: unknown, exitCode: number = EXIT_CODES.success): void {
    if (!this.jsonEnabled()) {
      return
    }

    const fields = this.parsedFlags?.fields
    const payload = toJsonPayload(this.maskForOutput(data))

    writeJson(payload, typeof data === 'string' ? undefined : fields)
    throw new CommandExit(exitCode)
  }

  /**
   * How every command opens: record the flags, build the surface, draw the title.
   *
   * `parsedFlags` is set here rather than by hand on the line after `parse`, because `--fields`,
   * `--show-sensitive` and `--force` all reach the JSON emitter and the masker through it — and a
   * command that forgot the assignment ignored them silently.
   *
   * The order is the point. The intro comes *above* the client because resolving a token is a
   * spinner and a picker, and being asked which organization before being told what the command is
   * reads as a question with no heading. Holding that by hand in 103 commands is how it drifts.
   */
  protected async open(intro: string, flags: Record<string, unknown>): Promise<Ui> {
    this.parsedFlags = flags as NonNullable<typeof this.parsedFlags>

    const ui = await this.ui()

    ui.intro(intro)

    return ui
  }

  /**
   * The client and the context every resolver takes, for a `ui` that is already open.
   *
   * `deploy`, `ship` and `deploy:monitor` need this because their slide-in belongs between the
   * title and the client: the art answers the banner, and resolving a token is a spinner and a
   * picker that would otherwise land in the middle of it.
   */
  protected async connect(
    ui: Ui,
    options: { organization?: string | undefined; ignoreLocalConfig?: boolean } = {},
  ): Promise<{ client: CloudClient; context: ResolverContext }> {
    const client = await this.client(ui, options)

    return { client, context: { client, ui, interactive: this.isInteractive } }
  }

  /** `open`, then `connect`. What every command that is not announcing itself in ASCII does. */
  protected async begin(
    intro: string,
    flags: Record<string, unknown>,
    options: { organization?: string | undefined; ignoreLocalConfig?: boolean } = {},
  ): Promise<{ ui: Ui; client: CloudClient; context: ResolverContext }> {
    const ui = await this.open(intro, flags)

    return { ui, ...(await this.connect(ui, options)) }
  }

  /** Masking is a parameter, never global state — see `src/core/sensitive.ts`. */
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
        /** `--limit` on a `*:list`; see `browse`. */
        limit?: number | undefined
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
   * A `*:list`: emit, say so when there is nothing, draw the table, open what was picked.
   *
   * The same table the resolver's picker draws — `choose` in `resolve.ts` builds its rows and its
   * `describe` identically, from the same `Columns`. That is the point of having it here rather
   * than seventeen times: picking a resource looks the same wherever you are asked, and keeping
   * the two in step stops being a thing to remember.
   *
   * **`announce` follows `opens`.** A table that hands off to a detail view must not collapse into
   * a box, because the `dataList` a line later says all of it again; a table that is the outcome
   * must. That rule was written down and held by hand in every list command.
   */
  protected async browse<T>(
    ui: Ui,
    fetchPage: (page: number, name?: string) => Promise<Page<T>>,
    options: {
      /** The word for one of them, for the box a pick collapses into. */
      label: string
      /** The spinner over the first page: `Fetching caches...`. */
      fetching: string
      empty: string
      id: (item: T) => string
      columns: Columns<T>
      /** The detail command a row opens. Left off when the table is the outcome. */
      opens?: string
      /** Ids that command needs before the row's own, when it is scoped to a parent. */
      scope?: readonly string[]
      /** A deployment has no name: its id is the handle and the qualifier trails it. */
      describe?: (row: readonly string[]) => { value: string; info?: string | undefined }
      /** `fetchPage` honors `name` with `filter[name]`, so the table's search can ask the API. */
      filtersByName?: boolean
    },
  ): Promise<void> {
    const source = this.listing((page) => fetchPage(page))

    await this.emitListingAndExit(source)
    await ui.spin(options.fetching, () => source.more())

    if (source.items.length === 0) {
      ui.warning(options.empty)

      return
    }

    this.sayIfLimited(ui, source)

    const describe =
      options.describe ?? ((row: readonly string[]) => ({ value: row[1] ?? '', info: row[0] }))

    const seen = new Map<string, T>()

    const toRows = (items: readonly T[]): string[][] =>
      items.map((item) => {
        seen.set(options.id(item), item)

        return [options.id(item), ...options.columns.row(item)]
      })

    const chosen = await ui.dataTable({
      headers: options.columns.headers,
      rows: toRows(source.items),
      feed: feedFor(
        source,
        toRows,
        options.filtersByName === true
          ? async (query) => toRows((await fetchPage(1, query)).items)
          : undefined,
      ),
      describe: (row) => ({ ...describe(row), title: options.label }),
      announce: options.opens === undefined,
    })

    const picked = chosen === null ? undefined : seen.get(chosen[0] ?? '')

    if (options.opens === undefined || picked === undefined) {
      return
    }

    await this.runSubcommand(options.opens, [...(options.scope ?? []), options.id(picked)])
  }

  /** What a `*:list` prints from: every page there is, as far as `--limit` allows. */
  protected listing<T>(fetchPage: (page: number) => Promise<Page<T>>): Listing<T> {
    return listing(fetchPage, { limit: limitFrom(this.parsedFlags?.limit) })
  }

  /** On a JSON run, every page up to the limit and then the end; otherwise nothing. */
  protected async emitListingAndExit<T>(source: Listing<T>): Promise<void> {
    if (!this.jsonEnabled()) {
      return
    }

    await source.all()

    // Before the emit, which ends the process. On stderr, so the payload is still the array it
    // always was — only longer.
    if (source.truncated) {
      writeWarningJson(truncatedMessage(source.items.length, source.total, false))
    }

    this.emitJsonAndExit(source.items)
  }

  /**
   * Known after the first page, so it is said before the table rather than when someone scrolls
   * into the end of it.
   */
  protected sayIfLimited<T>(ui: Ui, source: Listing<T>): void {
    if (source.total !== null && source.total > source.limit) {
      ui.info(truncatedMessage(source.limit, source.total, true))
    }
  }

  /**
   * Confirm, do it, say so. Every delete command is this; the two strings differ per command.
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
  }

  /**
   * Which fields an update touches: the flags decide, and when none were passed a multiselect
   * asks. The prompt has no `required`, so picking nothing is an error afterwards with its own
   * wording.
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
    // `!== undefined`, not truthiness: an empty string is how a flag detaches or clears a value.
    const passed = fields.filter((field) => flags[flagFor(field)] !== undefined)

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

  /** Old value then new, before anything is sent. */
  protected reportChange(ui: Ui, label: string, was: string | null, now: string): void {
    ui.dataList([[label, [[`${was ?? '—'} →`, now]]]])
  }

  private connected: CloudClient | undefined

  /**
   * The API client for this run, built once.
   *
   * Choosing the token is choosing the organization, and with several stored that means asking —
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

    warnIfCleartext(ui, this.jsonEnabled())

    this.connected = createCloudClient({ token })

    return this.connected
  }

  /**
   * Runs another command and lets its ending be an ending.
   *
   * `this.exit()` throws, and oclif's `runCommand` does not catch it — so a nested command that
   * finishes normally lands in the caller's `catch` as `EEXIT: 0` and is reported as a failure.
   * `ship` hands off to `deploy`, `deploy` hands back to `ship`, and both did exactly that.
   *
   * A non-zero ending is still an ending: it stops the caller too, with the same code, because
   * the work the caller was doing did not finish either.
   */
  protected async runSubcommand(id: string, argv: readonly string[] = []): Promise<void> {
    try {
      await this.config.runCommand(id, [...argv])
    } catch (error) {
      const code = exitCodeOf(error)

      if (code === undefined) {
        throw error
      }

      if (code !== 0) {
        this.exit(code)
      }
    }
  }

  override async catch(error: unknown): Promise<never> {
    if (error instanceof CommandExit) {
      return this.exit(error.exitCode) as never
    }

    // `this.exit()` throws oclif's `ExitError`, and a command that ended itself has already said
    // whatever it had to say — oclif's own renderer prints nothing for it, which is the tell.
    // Reporting it drew `✘ EEXIT: 1` *underneath* the real message, plus an offer of a stack trace
    // for something that is not a bug. Narrow on the class, not on `oclif.exit`: every `CLIError`
    // carries that, defaulted to 2, so a genuine one would vanish instead.
    if (error instanceof ExitError) {
      return this.exit(error.oclif.exit ?? EXIT_CODES.failure) as never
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

      return this.report(error.message, error.exitCode, undefined, error.tone)
    }

    if (isUsageError(error)) {
      if (this.jsonEnabled()) {
        writeErrorJson({ message: error.message, code: 'invalid_usage' })

        return this.exit(EXIT_CODES.usage) as never
      }

      return this.report(error.message, EXIT_CODES.usage)
    }

    const message = error instanceof Error ? error.message : String(error)

    if (this.jsonEnabled()) {
      writeErrorJson({ message, code: 'command_failed' })

      return this.exit(EXIT_CODES.failure) as never
    }

    // Unexpected: a bug rather than a message for someone, so the stack is worth keeping — but
    // behind a flag, since a Node stack trace is not an error report anyone can act on.
    return this.report(
      message,
      EXIT_CODES.failure,
      error instanceof Error ? error.stack : undefined,
    )
  }

  /**
   * An error, in the timeline like everything else.
   *
   * oclif's renderer used to do this, which meant the one output a person sees most often was the
   * one piece that did not belong to us — ` › Error:` chrome, no rail, and a stack trace under
   * `pnpm dev` because `bin/dev.ts` passes `development: true`.
   */
  private async report(
    message: string,
    exitCode: number,
    stack?: string,
    tone: 'error' | 'warning' = 'error',
  ): Promise<never> {
    const ui = await this.ui()

    ui.note(message, tone)

    if (stack !== undefined) {
      if (process.env.DEBUG === undefined) {
        ui.info('Re-run with `DEBUG=*` for the stack trace.')
      } else {
        ui.note(stack, 'warning')
      }
    }

    return this.exit(exitCode) as never
  }
}

/** oclif signals an exit with `ExitError`; ours is `CommandExit`. Both carry the code. */
function exitCodeOf(error: unknown): number | undefined {
  if (error instanceof CommandExit) {
    return error.exitCode
  }

  const oclif = (error as { oclif?: { exit?: number } } | null)?.oclif

  return typeof oclif?.exit === 'number' ? oclif.exit : undefined
}

// Once per process: a command that runs another connects twice and the second warning says nothing new.
let warnedCleartext = false

function warnIfCleartext(ui: Ui, json: boolean): void {
  if (warnedCleartext || !sendsTokenInCleartext()) {
    return
  }

  warnedCleartext = true

  const message = '`CLOUD_BASE_URL` is not https, so your API token is sent unencrypted.'

  if (json) {
    writeWarningJson(message)

    return
  }

  ui.warning(message)
}

/**
 * Something the parser refused, which `package.json`'s `exitCodes` says ends in 2.
 *
 * oclif's own parse errors all carry `parse`. A flag whose `parse` threw — `booleanFlag` refusing
 * `ture` — is a plain error the parser tags with `failedFlagParsing` instead. Matching the tag is
 * safe only because `exitCodes.default` is 1: every other `CLIError` would otherwise carry 2 too.
 */
const isUsageError = (error: unknown): error is Error =>
  error instanceof Error &&
  ('parse' in error || (error as { oclif?: { exit?: number } }).oclif?.exit === EXIT_CODES.usage)
