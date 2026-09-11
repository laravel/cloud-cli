import { Command, Flags } from '@oclif/core'
import type { CloudClient } from '../api/client.js'
import { createCloudClient } from '../api/client.js'
import type { AnyModel } from '../models/define-model.js'
import type { Ui } from '../ui/silent.js'
import { apiTokenFromEnvironment } from '../services/cloud.js'
import { ConfigStore } from '../services/config-store.js'
import { CloudError, CommandExit } from './errors.js'
import { EXIT_CODES } from './exit-codes.js'
import { isInteractive, wantsJson } from './interactivity.js'
import { toJsonPayload, writeErrorJson, writeJson } from './json-output.js'

/**
 * The base every command extends. Port of `App\Commands\BaseCommand`.
 *
 * oclif's own JSON convention is inverted from ours — it emits `run()`'s return value, last,
 * pretty-printed and colourised — so `jsonEnabled` and `logJson` are overridden below and
 * commands emit explicitly instead of returning a value.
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

  /** Set by a subclass so `--json` and the help text know the available field list. */
  static jsonModel?: AnyModel
  static jsonModelIsCollection = false

  protected configStore = new ConfigStore()

  /**
   * True when `--json` was passed *or* the run is not interactive. Parse-independent on purpose:
   * oclif calls this before `parse()` when rendering an error.
   */
  override jsonEnabled(): boolean {
    return wantsJson(this.argv)
  }

  get isInteractive(): boolean {
    return isInteractive(this.argv)
  }

  /**
   * Neutralises oclif's automatic emit of `run()`'s return value and replaces its pretty-printed,
   * colourised format with the compact single line the PHP CLI produces.
   */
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

  /**
   * Masks sensitive values unless `--show-sensitive` was passed, using the model the command
   * declared. Replaces the PHP's global `SensitiveValues::$reveal` static.
   */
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

  /** Populated by subclasses after `this.parse(...)` so the base class can read global flags. */
  protected parsedFlags:
    | { fields?: string | undefined; 'show-sensitive'?: boolean | undefined }
    | undefined

  /**
   * The human output surface. Returns no-ops on JSON runs, so a command can call `ui.intro(...)`
   * unconditionally without leaking chrome into machine output — and Ink is only imported when
   * there is actually a human to render for.
   */
  protected async ui(): Promise<Ui> {
    if (this.jsonEnabled()) {
      const { silentUi } = await import('../ui/silent.js')

      return silentUi
    }

    return import('../ui/output.js')
  }

  protected client(): CloudClient {
    return createCloudClient({ token: this.resolveApiToken() })
  }

  /**
   * `LARAVEL_CLOUD_TOKEN` wins over stored tokens. The full multi-token, multi-organisation
   * ladder from `HasAClient::resolveApiToken()` lands with the auth commands.
   */
  protected resolveApiToken(): string {
    const fromEnvironment = apiTokenFromEnvironment()

    if (fromEnvironment !== null) {
      return fromEnvironment
    }

    const tokens = this.configStore.apiTokens()
    const token = tokens[0]

    if (token === undefined) {
      throw new CloudError(
        'You are not authenticated with Laravel Cloud. Run `cloud auth` to log in, or set LARAVEL_CLOUD_TOKEN.',
        { code: 'auth_required', exitCode: EXIT_CODES.authRequired },
      )
    }

    return token
  }

  /**
   * Human errors go to stdout through the UI layer; machine errors go to stderr as one line of
   * JSON. Both paths exit non-zero.
   */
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
