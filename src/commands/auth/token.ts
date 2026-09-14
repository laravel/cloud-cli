import { Flags } from '@oclif/core'
import { createCloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { API_TOKEN_ENV_VAR, apiTokenFromEnvironment } from '../../core/cloud.js'
import { writeWarningJson } from '../../core/json-output.js'
import { revealFile } from '../../core/open.js'
import { maskWithSuffix } from '../../core/sensitive.js'
import { readPipedInput } from '../../core/stdin.js'
import { OrganizationModel } from '../../models/organization.js'
import { link } from '../../ui/elements.js'
import type { Ui } from '../../ui/headless.js'

/** Where a token came from: the config file, or the environment variable that outranks it. */
type Source = { token: string; source: string }

export default class AuthToken extends CloudCommand {
  static override description = 'Manage Laravel Cloud API tokens'

  static override examples = [
    '<%= config.bin %> auth:token --list',
    '<%= config.bin %> auth:token --add --token=…',
    'pbpaste | <%= config.bin %> auth:token --add',
  ]

  static override flags = {
    add: Flags.boolean({ description: 'Add a new API token' }),
    remove: Flags.boolean({ description: 'Remove an API token' }),
    token: Flags.string({
      description:
        'The API token to add or remove, for non-interactive use (may also be piped to STDIN)',
    }),
    reveal: Flags.boolean({ description: 'Reveal the config file in Finder' }),
    list: Flags.boolean({ description: 'List API tokens' }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(AuthToken)

    this.parsedFlags = flags

    const ui = await this.ui()
    const tokens = this.configStore.apiTokens()

    ui.intro('Laravel Cloud API Tokens')

    if (flags.reveal === true) {
      await revealFile(this.configStore.path)

      ui.outro(`Revealed ${this.configStore.path}`)

      return
    }

    if (flags.remove === true) {
      return this.remove(ui, tokens, flags.token)
    }

    if (flags.list === true) {
      return this.list(ui, tokens)
    }

    if (flags.add === true) {
      return this.add(ui, tokens, flags.token)
    }

    if (!this.isInteractive) {
      this.failAndExit('Choose an action: --add, --remove, or --list.')
    }

    const action = await ui.select({
      label: 'What would you like to do?',
      options: [
        { value: 'add', label: 'Add a new API token' },
        { value: 'remove', label: 'Remove an API token' },
        { value: 'list', label: 'List API tokens' },
      ],
    })

    if (action === 'remove') {
      return this.remove(ui, tokens, flags.token)
    }

    if (action === 'list') {
      return this.list(ui, tokens)
    }

    return this.add(ui, tokens, flags.token)
  }

  private async add(ui: Ui, existing: readonly string[], given?: string): Promise<void> {
    let token = await tokenFromInput(given)

    if (token === null) {
      if (!this.isInteractive) {
        this.failAndExit('No API token given. Pass --token=<token> or pipe the token to STDIN.')
      }

      ui.callout('Documentation', [
        'Learn how to create an API token here:',
        link(
          'https://cloud.laravel.com/docs/api/authentication#create-an-api-token',
          'https://cloud.laravel.com/docs/api/authentication',
        ),
      ])

      token = await ui.password({ label: 'Laravel Cloud API token', required: true })
    }

    const message = existing.includes(token)
      ? `API token already saved in ${this.configStore.path}`
      : `API token saved to ${this.configStore.path}`

    if (!existing.includes(token)) {
      this.configStore.addApiToken(token)
    }

    this.warnAboutEnvironmentToken(ui)

    this.emitJson(message)

    ui.outro(message)
  }

  private async remove(ui: Ui, existing: readonly string[], given?: string): Promise<void> {
    if (existing.length === 0) {
      this.failAndExit('No API tokens to remove.')
    }

    let token = await tokenFromInput(given)

    if (token !== null && !existing.includes(token)) {
      this.failAndExit(`Provided API token is not saved in ${this.configStore.path}.`)
    }

    if (token === null) {
      if (!this.isInteractive) {
        this.failAndExit('No API token given. Pass --token=<token> or pipe the token to STDIN.')
      }

      const options = await ui.spin('Fetching token details', () =>
        Promise.all(existing.map(async (value) => ({ value, label: await tokenLabel(value) }))),
      )

      token = await ui.select({ label: 'Select a token to remove', options })
    }

    this.configStore.removeApiToken(token)

    this.emitJson('API token removed')

    ui.outro('API token removed')
  }

  private async list(ui: Ui, stored: readonly string[]): Promise<void> {
    const fromEnvironment = apiTokenFromEnvironment()

    const sources: Source[] = [
      // The environment variable outranks the file, so it is listed first.
      ...(fromEnvironment === null ? [] : [{ token: fromEnvironment, source: API_TOKEN_ENV_VAR }]),
      ...stored.map((token) => ({ token, source: this.configStore.path })),
    ]

    if (sources.length === 0) {
      this.failAndExit('No API tokens found.')
    }

    const reveal = this.parsedFlags?.['show-sensitive'] === true

    const rows = await ui.spin('Fetching token details', () =>
      Promise.all(
        sources.map(async (entry) => ({
          organization: await organizationName(entry.token),
          token: maskWithSuffix(entry.token, reveal),
          source: entry.source,
        })),
      ),
    )

    this.emitJsonAndExit(rows)

    ui.table({
      headers: ['Organization', 'API Token', 'Source'],
      rows: rows.map((row) => [row.organization, row.token, row.source]),
    })

    ui.outro()
  }

  /**
   * A saved token is dead weight while the environment variable is set, so say so rather than let
   * the next command look like it ignored the token that was just stored.
   */
  private warnAboutEnvironmentToken(ui: Ui): void {
    if (apiTokenFromEnvironment() === null) {
      return
    }

    const message = `${API_TOKEN_ENV_VAR} is set in your environment and takes precedence over saved tokens. Unset it to use the tokens in ${this.configStore.path}.`

    if (this.jsonEnabled()) {
      writeWarningJson(message)

      return
    }

    ui.warning(message)
  }
}

async function tokenFromInput(given?: string): Promise<string | null> {
  const piped = given ?? (await readPipedInput())

  return piped === null || piped === undefined || piped.trim() === '' ? null : piped.trim()
}

/**
 * Empty when the token cannot be used. A dead token is the one most likely to be listed or
 * removed, and the PHP lets the 401 escape — so `auth:token --list` fails outright rather than
 * showing you which of your tokens has expired.
 */
async function organizationName(token: string): Promise<string> {
  try {
    const { data } = await createCloudClient({ token }).GET('/meta/organization')

    return data === undefined ? '' : OrganizationModel.fromResource(data.data).name
  } catch {
    return ''
  }
}

/**
 * The organisation a token belongs to, so a list of them can be told apart. The PHP labels each
 * option with the raw token, which is unpickable once there is more than one — they share a
 * prefix and run past the width of the box.
 */
async function tokenLabel(token: string): Promise<string> {
  const organization = await organizationName(token)
  const masked = maskWithSuffix(token, false)

  return organization === '' ? masked : `${organization} (${masked})`
}
