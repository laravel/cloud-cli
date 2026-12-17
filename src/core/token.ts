import { createCloudClient } from '../api/client.js'
import { CloudApiError } from '../api/errors.js'
import { OrganizationModel } from '../models/organization.js'
import type { Organization } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { API_TOKEN_ENV_VAR, apiTokenFromEnvironment } from './cloud.js'
import type { ConfigStore } from './config-store.js'
import { CloudError } from './errors.js'
import { EXIT_CODES } from '@laravel/baton/core'
import { localConfig } from './local-config.js'

/**
 * Which token — and so which organization — a command runs as.
 *
 * One stored token per organization, so choosing a token is choosing an organization. The ladder
 * runs before anything else a command does, which is why every command opens with the
 * organization picker when more than one is stored.
 */

export type TokenContext = {
  config: ConfigStore
  ui: Ui
  interactive: boolean
  /** `--organization`, matched on id, name or slug. */
  organization?: string | undefined
  /** `repo-config`'s stored default is ignored when the command is about to rewrite it. */
  ignoreLocalConfig?: boolean
}

/**
 * The organization chosen for this process.
 *
 * Choosing a token is choosing an organization, and that is a decision rather than a lookup — so a
 * command that runs another must not ask again. Opening a row in `application:list` is one piece
 * of work, and re-running the ladder for it would mean the picker a second time plus one
 * `/meta/organization` per stored token to build it. The rail closes once per process for exactly
 * this reason; so does this.
 *
 * `--organization` always gets a fresh answer, and its answer is remembered: the command a list
 * opens is handed no flags, so without it the picker would come back for the second command.
 * `ignoreLocalConfig` is neither read nor kept, since `repo:config` is about to change the default.
 */
let chosen: string | undefined

/**
 * The organization this process acts as, once it has been said out loud.
 *
 * Only set when it was *chosen* between several — by the picker, or by the default `repo:config`
 * wrote. With one stored token nothing was decided and there is nothing to report; the list
 * commands that need the context say it themselves.
 */
let announced: string | undefined

export const announcedOrganization = (): string | undefined => announced

export async function resolveApiToken(context: TokenContext): Promise<string> {
  const keeps = context.ignoreLocalConfig !== true

  if (keeps && context.organization === undefined && chosen !== undefined) {
    return chosen
  }

  const token = await selectApiToken(context)

  if (keeps) {
    chosen = token
  }

  return token
}

/** Only for tests: the process-wide choice is meant to outlive every command in a run. */
export const forgetChosenToken = (): void => {
  chosen = undefined
}

/** Only called when the answer is not already known; see `chosen`. */
async function selectApiToken(context: TokenContext): Promise<string> {
  const fromEnvironment = apiTokenFromEnvironment()

  if (fromEnvironment !== null) {
    if (context.organization !== undefined) {
      await assertBelongsTo(context, fromEnvironment, context.organization)
    }

    return fromEnvironment
  }

  const tokens = context.config.apiTokens()

  // A named organization is checked even against one token, or a typo would quietly run as it.
  if (tokens.length === 1 && tokens[0] !== undefined && context.organization === undefined) {
    return tokens[0]
  }

  if (tokens.length === 0) {
    throw notAuthenticated()
  }

  // Both under the one spinner. The local default costs a dynamic import and a `git rev-parse`,
  // and doing it afterwards left a bare third of a second between the spinner and the picker.
  const [owners, preferred] = await context.ui.spin('Fetching token details...', () =>
    Promise.all([
      organizationsFor(tokens),
      context.ignoreLocalConfig === true ? null : localOrganizationId(),
    ]),
  )

  // A token the API no longer accepts is dropped rather than offered again.
  if (owners.size < tokens.length) {
    context.config.setApiTokens([...owners.keys()])
  }

  if (owners.size === 0) {
    throw new CloudError(
      'All stored API tokens are no longer valid. Please re-authenticate with: cloud auth',
      { code: 'auth_required', exitCode: EXIT_CODES.authRequired },
    )
  }

  if (context.organization !== undefined) {
    return named(owners, context.organization)
  }

  const [sole] = [...owners.keys()]

  if (owners.size === 1 && sole !== undefined) {
    return sole
  }

  if (preferred !== null) {
    const token = tokenFor(owners, preferred)

    if (token !== null) {
      // Said out loud even though nobody was asked: a stored default is still a choice between
      // several organizations, and which one a command is about to write to is worth knowing.
      announced = owners.get(token)?.name

      if (announced !== undefined) {
        context.ui.value('Organization', announced)
      }

      return token
    }
  }

  if (!context.interactive) {
    throw new CloudError(
      'Multiple API tokens found. Pass `--organization=<id|name|slug>`, run `cloud repo:config --organization=<id|name|slug>` to set a default for this repository, or use `cloud auth:token --list` to see which organization each token belongs to.',
      { code: 'auth_required', exitCode: EXIT_CODES.authRequired },
    )
  }

  const picked = await context.ui.select({
    label: 'Organization',
    options: [...owners].map(([token, organization]) => ({
      value: token,
      label: organization.name,
    })),
  })

  // The picker's own collapse is the announcement; this just records that it happened.
  announced = owners.get(picked)?.name

  return picked
}

const notAuthenticated = (): CloudError =>
  new CloudError(
    `Not authenticated. Run \`cloud auth\`, set ${API_TOKEN_ENV_VAR} in your environment, or run \`cloud auth:token --add --token=<token>\` to save one.`,
    { code: 'auth_required', exitCode: EXIT_CODES.authRequired },
  )

const matches = (organization: Organization, wanted: string): boolean =>
  organization.id === wanted || organization.name === wanted || organization.slug === wanted

function named(owners: Map<string, Organization>, wanted: string): string {
  for (const [token, organization] of owners) {
    if (matches(organization, wanted)) {
      return token
    }
  }

  const available = [...owners.values()].map((organization) => organization.name).join(', ')

  throw new CloudError(
    `Unable to resolve organization [${wanted}]. Available organizations: ${available}.`,
  )
}

/** What `repo-config` wrote for this project, if anything. Read before the owners are known. */
async function localOrganizationId(): Promise<string | null> {
  const wanted = (await localConfig()).organization_id

  return typeof wanted === 'string' && wanted !== '' ? wanted : null
}

/** The stored token belonging to an organization id, or null when none of them does. */
function tokenFor(owners: Map<string, Organization>, id: string): string | null {
  for (const [token, organization] of owners) {
    if (organization.id === id) {
      return token
    }
  }

  return null
}

/** Keyed by token, so the choice of organization is the choice of credential. */
async function organizationsFor(tokens: readonly string[]): Promise<Map<string, Organization>> {
  const owners = new Map<string, Organization>()

  const found = await Promise.all(
    tokens.map(async (token) => [token, await organizationFor(token)] as const),
  )

  for (const [token, organization] of found) {
    if (organization !== null) {
      owners.set(token, organization)
    }
  }

  return owners
}

/** Null for a rejected token. Anything else is a real failure and stops the command. */
async function organizationFor(token: string): Promise<Organization | null> {
  try {
    const { data } = await createCloudClient({ token }).GET('/meta/organization')

    return data === undefined ? null : OrganizationModel.fromResource(data.data)
  } catch (error) {
    if (error instanceof CloudApiError && error.status === 401) {
      return null
    }

    throw error
  }
}

/**
 * An explicitly named organization is an assertion, not a selector: the environment holds one
 * token, so a mismatch means the wrong credential rather than the wrong choice.
 */
async function assertBelongsTo(
  context: TokenContext,
  token: string,
  wanted: string,
): Promise<void> {
  const organization = await context.ui.spin('Verifying organization...', () =>
    organizationFor(token),
  )

  if (organization === null) {
    throw new CloudError(
      `The API token in ${API_TOKEN_ENV_VAR} was rejected. Check that variable, or unset it to use the tokens in ${context.config.path}.`,
      { code: 'auth_required', exitCode: EXIT_CODES.authRequired },
    )
  }

  if (!matches(organization, wanted)) {
    throw new CloudError(
      `The API token in ${API_TOKEN_ENV_VAR} belongs to [${organization.name}], not [${wanted}]. Unset that variable to use the tokens in ${context.config.path}.`,
    )
  }
}
