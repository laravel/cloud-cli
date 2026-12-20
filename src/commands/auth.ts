import { createCloudClient } from '../api/client.js'
import { CloudApiError } from '../api/errors.js'
import type { CliAuthToken } from '../api/undocumented.js'
import {
  findAvailablePort,
  pkce,
  waitForExchangeCode,
  waitForPastedCode,
} from '../core/auth-server.js'
import { API_TOKEN_ENV_VAR, apiTokenFromEnvironment } from '../core/cloud.js'
import { CloudCommand, hidingOrganization } from '../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CommandExit, EXIT_CODES } from '@laravel/baton/core'
import { openUrl } from '../core/open.js'
import { OrganizationModel } from '../models/organization.js'
import type { Ui } from '../ui/headless.js'

/**
 * Sign in through the browser. Cloud redirects back to a page served on localhost carrying a
 * one-shot code, which is exchanged for one API token per organization the account can reach.
 *
 * When the browser is on another machine, that redirect goes nowhere; a person at a terminal can
 * paste the URL it was sent to instead, and whichever arrives first is used.
 *
 * Needs no token of its own, so it never asks for a client the way every other command does.
 */
export default class Auth extends CloudCommand {
  static override baseFlags = hidingOrganization(CloudCommand.baseFlags)

  static override description = 'Authenticate with Laravel Cloud using browser-based OAuth'

  static override aliases = ['login']

  static override examples = cli('auth')

  async run(): Promise<void> {
    const { flags } = await this.parse(Auth)
    const ui = this.open('Authentication', flags)

    const port = await findAvailablePort()

    if (port === null) {
      return this.stop(ui, 'Could not find an available port.')
    }

    ui.info(`Starting local server on port ${port}...`)

    // No token yet, so the client is built without one rather than resolved.
    const client = createCloudClient({ token: '' })
    const { verifier, challenge } = pkce()

    const session = await attempt(
      () =>
        ui.spin('Creating auth session...', () =>
          client.POST('/cli/auth-sessions', {
            body: { port, code_challenge: challenge, code_challenge_method: 'S256' },
          }),
        ),
      'Failed to create auth session',
    )

    if (typeof session === 'string') {
      return this.stop(ui, session)
    }

    const redirectUrl = session.data?.redirect_url ?? ''
    const state = session.data?.state

    // Waiting without one would mean accepting a code from anyone, which is the attack.
    if (state === undefined || state === '') {
      return this.stop(ui, 'Laravel Cloud did not return a sign-in state.')
    }

    ui.info(`Opening browser: ${redirectUrl}`)

    await openUrl(redirectUrl)

    ui.info('Waiting for authentication...')

    const code = await this.exchangeCode(port, state)

    if (code === null) {
      return this.stop(ui, 'Authentication canceled or timed out.')
    }

    const exchanged = await attempt(
      () =>
        ui.spin('Exchanging code for tokens...', () =>
          client.POST('/cli/auth-sessions/exchange', {
            body: { exchange_code: code, code_verifier: verifier },
          }),
        ),
      'Failed to exchange code',
      'Invalid exchange code.',
    )

    if (typeof exchanged === 'string') {
      return this.stop(ui, exchanged)
    }

    const tokens = exchanged.data?.tokens ?? []

    await this.save(ui, tokens)

    for (const { organization_name: name } of tokens) {
      ui.success(`Authenticated with \`${name}\`.`)
    }

    if (apiTokenFromEnvironment() !== null) {
      ui.warning(
        `${API_TOKEN_ENV_VAR} is set in your environment and takes precedence over these tokens. Unset it to use them.`,
      )
    }

    ui.success(`Tokens saved to \`${this.configStore.path}\`.`)
  }

  /**
   * The callback, raced against a pasted URL when someone is at the terminal to paste one. The
   * loser is stopped, so neither the port nor stdin is held once the code is in.
   */
  private async exchangeCode(port: number, state: string): Promise<string | null> {
    if (!this.isInteractive || !process.stdin.isTTY) {
      return waitForExchangeCode(port, state)
    }

    const done = new AbortController()

    const code = await Promise.race([
      waitForExchangeCode(port, state, done.signal),
      waitForPastedCode(
        state,
        {
          input: process.stdin,
          output: process.stdout,
          prompt: 'Browser on another machine? Paste the URL it was redirected to: ',
          rejected: 'That URL does not carry a sign-in code for this session.',
        },
        done.signal,
      ),
    ])

    done.abort()

    return code
  }

  /**
   * Keyed by organization so re-authenticating replaces that organization's token rather than
   * stacking a second one beside it. A stored token the API no longer accepts is dropped.
   */
  private async save(ui: Ui, tokens: readonly CliAuthToken[]): Promise<void> {
    const byOrganization = await ui.spin('Syncing tokens...', async () => {
      const existing = new Map<string, string>()

      for (const token of this.configStore.apiTokens()) {
        const id = await organizationId(token)

        if (id !== null) {
          existing.set(id, token)
        }
      }

      for (const { token } of tokens) {
        const id = await organizationId(token)

        if (id !== null) {
          existing.set(id, token)
        }
      }

      return existing
    })

    this.configStore.setApiTokens([...byOrganization.values()])
  }

  private stop(ui: Ui, message: string): never {
    ui.error(message)

    throw new CommandExit(EXIT_CODES.failure)
  }
}

/**
 * The key a token is stored under, or null when the API rejected it. Any other failure (a 5xx, a
 * 429) says nothing about the token, so it is kept under its own value rather than dropped.
 */
export async function organizationId(token: string): Promise<string | null> {
  try {
    const { data } = await createCloudClient({ token }).GET('/meta/organization')

    return data === undefined ? token : OrganizationModel.fromResource(data.data).id
  } catch (error) {
    if (!(error instanceof CloudApiError)) {
      throw error
    }

    return error.status === 401 ? null : token
  }
}

/**
 * Runs the request and turns a failure into the line to print. A 422 is the API naming what was
 * wrong, so it is reported as it came rather than wrapped.
 */
async function attempt<T>(
  work: () => Promise<T>,
  wrapped: string,
  fallback?: string,
): Promise<T | string> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof CloudApiError)) {
      throw error
    }

    if (error.status !== 422) {
      return `${wrapped}: ${error.message}`
    }

    if (error.fields === undefined) {
      return fallback ?? error.message
    }

    return Object.entries(error.fields)
      .map(([field, messages]) => `${titleCase(field)}: ${messages.join(', ')}`)
      .join('\n')
  }
}

/** `ucwords` — the API names a field `port`, and the line reads better as `Port`. */
const titleCase = (field: string): string =>
  field
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
