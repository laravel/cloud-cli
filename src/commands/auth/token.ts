import { Flags } from '@oclif/core'
import { createCloudClient } from '../../api/client.js'
import { CloudCommand, hidingOrganization } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { API_TOKEN_ENV_VAR, apiTokenFromEnvironment } from '../../core/cloud.js'
import { writeWarningJson, maskWithSuffix, readPipedInput } from '@laravel/baton/core'
import { pipedInput } from '../../core/piped-input.js'
import { revealFile } from '../../core/open.js'
import { OrganizationModel } from '../../models/organization.js'
import { link } from '@laravel/baton/callout'
import type { Ui } from '../../ui/headless.js'
import { CloudError } from '../../core/errors.js'

/** Where a token came from: the config file, or the environment variable that outranks it. */
type Source = { token: string; source: string }

export default class AuthToken extends CloudCommand {
  static override baseFlags = hidingOrganization(CloudCommand.baseFlags)

  static override description = 'Manage Laravel Cloud API tokens'

  static override examples = cli(
    'auth:token --list',
    'auth:token --add --token=…',
    'pbpaste | <%= config.bin %> auth:token --add',
    'op read op://Vault/Cloud/token | <%= config.bin %> auth:token --add --token-stdin',
  )

  static override flags = {
    add: Flags.boolean({ description: 'Add a new API token' }),
    remove: Flags.boolean({ description: 'Remove an API token' }),
    token: Flags.string({
      description:
        'The API token to add or remove, for non-interactive use (may also be piped to STDIN)',
    }),
    'token-stdin': Flags.boolean({
      description: 'Wait for the token on STDIN, however long the writer takes (e.g. `op read`)',
      exclusive: ['token', 'list', 'reveal'],
    }),
    reveal: Flags.boolean({ description: 'Reveal the config file in Finder' }),
    list: Flags.boolean({ description: 'List API tokens' }),
  }

  // `list` keeps a suffix so tokens stay tellable apart; masking by key would erase it.
  protected override maskForOutput(data: unknown): unknown {
    return data
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(AuthToken)

    const ui = this.open('API Tokens', flags)
    const tokens = this.configStore.apiTokens()
    const given =
      flags['token-stdin'] === true ? await pipedInput('token-stdin', true) : flags.token

    if (flags.reveal === true) {
      await revealFile(this.configStore.path)

      ui.success(`Configuration file \`${this.configStore.path}\` revealed.`)

      return
    }

    if (flags.remove === true) {
      return this.remove(ui, tokens, given)
    }

    if (flags.list === true) {
      return this.list(ui, tokens)
    }

    if (flags.add === true) {
      return this.add(ui, tokens, given)
    }

    if (!this.isInteractive) {
      throw new CloudError('Choose an action: --add, --remove, or --list.')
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
      return this.remove(ui, tokens, given)
    }

    if (action === 'list') {
      return this.list(ui, tokens)
    }

    return this.add(ui, tokens, given)
  }

  private async add(ui: Ui, existing: readonly string[], given?: string): Promise<void> {
    let token = await tokenFromInput(given)

    if (token === null) {
      if (!this.isInteractive) {
        throw new CloudError('No API token given. Pass --token=<token> or pipe the token to STDIN.')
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

    const where = existing.includes(token) ? 'already saved in' : 'saved to'
    const message = `API token ${where} ${this.configStore.path}`

    if (!existing.includes(token)) {
      this.configStore.addApiToken(token)
    }

    this.warnAboutEnvironmentToken(ui)

    this.emitJson(message)

    // Backticks and the stop belong to the human line only — `message` is the `--json` payload.
    ui.success(`API token ${where} \`${this.configStore.path}\`.`)
  }

  private async remove(ui: Ui, existing: readonly string[], given?: string): Promise<void> {
    if (existing.length === 0) {
      throw new CloudError('No API tokens to remove.')
    }

    let token = await tokenFromInput(given)

    if (token !== null && !existing.includes(token)) {
      throw new CloudError(`Provided API token is not saved in ${this.configStore.path}.`)
    }

    if (token === null) {
      if (!this.isInteractive) {
        throw new CloudError('No API token given. Pass --token=<token> or pipe the token to STDIN.')
      }

      const options = await ui.spin('Fetching token details...', () =>
        Promise.all(existing.map(async (value) => ({ value, label: await tokenLabel(value) }))),
      )

      token = await ui.select({ label: 'Select a token to remove', options })
    }

    this.configStore.removeApiToken(token)

    this.emitJson('API token removed')

    ui.success('API token removed.')
  }

  private async list(ui: Ui, stored: readonly string[]): Promise<void> {
    const fromEnvironment = apiTokenFromEnvironment()

    const sources: Source[] = [
      // The environment variable outranks the file, so it is listed first.
      ...(fromEnvironment === null ? [] : [{ token: fromEnvironment, source: API_TOKEN_ENV_VAR }]),
      ...stored.map((token) => ({ token, source: this.configStore.path })),
    ]

    if (sources.length === 0) {
      throw new CloudError('No API tokens found.')
    }

    const reveal = this.parsedFlags?.['show-sensitive'] === true

    const rows = await ui.spin('Fetching token details...', () =>
      Promise.all(
        sources.map(async (entry) => ({
          organization: await organizationName(entry.token),
          token: maskWithSuffix(entry.token, reveal),
          source: entry.source,
        })),
      ),
    )

    this.respond(rows)

    ui.table({
      headers: ['Organization', 'API Token', 'Source'],
      rows: rows.map((row) => [row.organization, row.token, row.source]),
    })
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
 * Empty when the token cannot be used. Letting the 401 escape would fail the whole command, and
 * a dead token is exactly the one you are trying to find.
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
 * The organization a token belongs to, so a list of them can be told apart. Raw tokens cannot be:
 * they share a prefix and run past the width of the box.
 */
async function tokenLabel(token: string): Promise<string> {
  const organization = await organizationName(token)
  const masked = maskWithSuffix(token, false)

  return organization === '' ? masked : `${organization} (${masked})`
}
