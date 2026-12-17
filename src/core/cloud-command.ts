import { writeWarningJson } from '@laravel/baton/core'
import { BaseCommand } from '@laravel/baton/oclif'
import { Flags } from '@oclif/core'
import type { CloudClient } from '../api/client.js'
import { createCloudClient } from '../api/client.js'
import { headlessUi, type Ui } from '../ui/headless.js'
import { sendsTokenInCleartext } from './cloud.js'
import { ConfigStore } from './config-store.js'
import type { ResolverContext } from './resolvers.js'
import { resolveApiToken } from './token.js'
import { DEFAULT_REGISTRY, updateNotice } from './update-notice.js'

/**
 * Baton's `BaseCommand`, plus what only Cloud has: its own views on the surface, and a client whose
 * token — and so whose organization — may take a question to choose.
 */
export abstract class CloudCommand extends BaseCommand<Ui> {
  static override baseFlags = {
    ...BaseCommand.baseFlags,
    'show-sensitive': Flags.boolean({
      description:
        'Reveal sensitive values (e.g. environment variables, connection credentials) in JSON output (masked by default)',
      helpGroup: 'GLOBAL',
    }),
    organization: Flags.string({
      description: 'The organization ID, name, or slug to run as',
      helpGroup: 'GLOBAL',
    }),
  }

  protected configStore = new ConfigStore()

  /** Cloud's timeline, once `init` has loaded it for a person to see. */
  private timeline: Ui | undefined

  /** As Baton's: the timeline is imported only when someone is watching. */
  override async init(): Promise<void> {
    await super.init()

    if (!this.jsonEnabled()) {
      this.timeline = await import('../ui/output.js')
    }
  }

  /** Baton's, then once per process the day's word on a newer version, for a person only. */
  protected override open(intro: string, flags: Record<string, unknown>): Ui {
    const ui = super.open(intro, flags)

    if (mentionedUpdate || this.jsonEnabled() || !this.isInteractive || this.id === 'self-update') {
      return ui
    }

    mentionedUpdate = true

    const newer = updateNotice({
      cacheDir: this.config.cacheDir,
      name: this.config.name,
      current: this.config.version,
      registry: this.config.scopedEnvVar('NPM_REGISTRY') ?? DEFAULT_REGISTRY,
    })

    if (newer !== null) {
      ui.info(
        `Version \`${newer}\` is available. Run \`${this.config.bin} self-update\` to update.`,
      )
    }

    return ui
  }

  /** Cloud's surface: Baton's, plus the deploy monitor, the log views and the watchtower. */
  protected override ui(): Ui {
    return this.jsonEnabled() ? headlessUi : (this.timeline ?? headlessUi)
  }

  /**
   * The client and the context every resolver takes, for a `ui` that is already open. For the
   * commands that have work to do between the title and the client; the rest call `begin`.
   */
  protected async connect(
    ui: Ui,
    options: { organization?: string | undefined; ignoreLocalConfig?: boolean } = {},
  ): Promise<{ client: CloudClient; context: ResolverContext }> {
    const client = await this.client(ui, options)

    return { client, context: { client, ui, interactive: this.isInteractive } }
  }

  /**
   * `open`, then `connect`. What every command that is not announcing itself in ASCII does.
   *
   * The title comes above the client because resolving a token is a spinner and a picker, and
   * being asked which organization before being told what the command is reads as a question with
   * no heading.
   */
  protected async begin(
    intro: string,
    flags: Record<string, unknown>,
    options: { organization?: string | undefined; ignoreLocalConfig?: boolean } = {},
  ): Promise<{ ui: Ui; client: CloudClient; context: ResolverContext }> {
    const ui = this.open(intro, flags)

    return { ui, ...(await this.connect(ui, options)) }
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

    const organization = options.organization ?? this.organizationFlag()

    const token = await resolveApiToken({
      config: this.configStore,
      ui,
      interactive: this.isInteractive,
      ...(organization === undefined ? {} : { organization }),
      ...(options.ignoreLocalConfig === true ? { ignoreLocalConfig: true } : {}),
    })

    warnIfCleartext(ui, this.jsonEnabled())

    this.connected = createCloudClient({ token })

    return this.connected
  }

  private organizationFlag(): string | undefined {
    const value = (this.parsedFlags as { organization?: unknown } | undefined)?.organization

    return typeof value === 'string' && value !== '' ? value : undefined
  }
}

/**
 * For the commands that never choose a token, where `--organization` would do nothing. Hidden
 * rather than removed: a subclass's static `baseFlags` must keep its parent's shape.
 */
export const hidingOrganization = <T extends { organization: object }>(flags: T): T => ({
  ...flags,
  organization: { ...flags.organization, hidden: true },
})

// A command that runs another opens twice; the second would repeat the notice.
let mentionedUpdate = false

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
