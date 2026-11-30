import { allOf, CommandExit, EXIT_CODES, type Form, type Page } from '@laravel/baton/core'
import { CloudApiError } from '../api/errors.js'
import { pageQuery, toPage } from '../api/pages.js'
import { integrationsUrl, OrganizationModel } from '../models/organization.js'
import { ResendDomainModel } from '../models/resend-domain.js'
import { ResendSendingKeyModel } from '../models/resend-sending-key.js'
import type { Environment, ResendDomain, ResendSendingKey } from '../models/types.js'
import { CloudError } from './errors.js'
import { dateTime } from './format.js'
import { openUrl } from './open.js'
import { resolveEnvironment } from './resolve-environment.js'
import type { ResolverContext } from './resolvers.js'
import { resolveApplication } from './resolvers.js'

/** Cloud answers 404 on every Resend endpoint when the organization doesn't have the integration. */
export async function whenResendIsAvailable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      throw new CloudError('Resend is not available for this organization.', {
        code: 'resource_not_found',
      })
    }

    throw error
  }
}

export const fetchResendDomains = async (
  context: ResolverContext,
  filters: { name?: string | undefined; status?: string | undefined },
  page = 1,
): Promise<Page<ResendDomain>> => {
  const { data } = await context.client.GET('/resend/domains', {
    params: {
      query: {
        ...pageQuery(page),
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
      },
    },
  })

  return toPage(data, (resource) => ResendDomainModel.fromResource(resource))
}

export const RESEND_DOMAIN_COLUMNS = {
  headers: ['ID', 'Name', 'Region', 'Status', 'Last Verified'],
  row: (domain: ResendDomain) => [
    domain.id,
    domain.name,
    domain.region,
    domain.status,
    dateTime(domain.lastVerifiedAt) ?? '—',
  ],
}

/** Not paginated: an organization has a handful of keys, and the endpoint sends them all. */
export const fetchSendingKeys = async (
  context: ResolverContext,
  environmentId: string,
): Promise<Page<ResendSendingKey>> => {
  const { data } = await context.client.GET('/environments/{environment}/resend/keys', {
    params: { path: { environment: environmentId } },
  })

  return toPage(data, ResendSendingKeyModel.fromWire)
}

export const SENDING_KEY_COLUMNS = {
  headers: ['ID', 'Name', 'Environments'],
  row: (key: ResendSendingKey) => [key.id, key.name, String(key.environmentCount)],
}

/**
 * With no environment given, only the application's environments in the right Resend state are
 * worth offering: picking one by local config or git branch often lands on one this command can't
 * act on.
 */
export async function resolveResendEnvironment(
  context: ResolverContext,
  identifier: string | undefined,
  attached: boolean,
): Promise<Environment> {
  if (identifier !== undefined) {
    return resolveEnvironment(context, identifier)
  }

  const application = await resolveApplication(context)
  const candidates = application.environments.filter(
    (environment) => (environment.resend !== null) === attached,
  )
  const [sole] = candidates

  if (sole === undefined) {
    throw new CloudError(
      attached
        ? `No environment in \`${application.name}\` has Resend attached.`
        : `Every environment in \`${application.name}\` already has Resend attached.`,
      { code: 'resource_not_found' },
    )
  }

  if (candidates.length === 1) {
    return resolveEnvironment(context, sole.id, { application })
  }

  if (!context.interactive) {
    const names = candidates.map((environment) => environment.name).join(', ')

    throw new CloudError(
      `More than one environment ${attached ? 'has' : 'is without'} Resend. Provide an environment ID or name: ${names}.`,
      { code: 'resource_not_found' },
    )
  }

  const chosen = await context.ui.select({
    label: 'Environment',
    options: candidates.map((environment) => ({ value: environment.id, label: environment.name })),
    info: (option) => option?.value,
  })

  // The picker collapses into the same box, so the environment is not announced a second time.
  return resolveEnvironment(context, chosen, { application, announce: false })
}

/**
 * Lower-cased, because an address is matched against these and Resend may store a domain as it
 * was typed. None at all fails: there is nothing to send from until one is verified, which only
 * the dashboard can do, so a person is offered the page.
 */
export async function verifiedSendingDomains(context: ResolverContext): Promise<string[]> {
  const domains = await whenResendIsAvailable(() =>
    context.ui.spin('Fetching sending domains...', () =>
      allOf((page) => fetchResendDomains(context, { status: 'verified' }, page), 'sending domains'),
    ),
  )

  if (domains.length > 0) {
    return domains.map((domain) => domain.name.toLowerCase())
  }

  const url = await integrationsUrlFor(context)
  const message = `No verified Resend sending domains found. Connect Resend and verify a domain at ${url}`

  if (!context.interactive) {
    throw new CloudError(message, { code: 'resource_not_found' })
  }

  context.ui.error(message)

  if (await context.ui.confirm({ label: 'Open integration settings in your browser?' })) {
    await openUrl(url)
  }

  throw new CommandExit(EXIT_CODES.failure)
}

async function integrationsUrlFor(context: ResolverContext): Promise<string> {
  const { data } = await context.ui.spin('Fetching organization...', () =>
    context.client.GET('/meta/organization'),
  )

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the organization.')
  }

  return integrationsUrl(OrganizationModel.fromResource(data.data))
}

/**
 * Both halves of the sender, each seeded with what it is now. Headless, a missing half keeps its
 * current value; with nothing current, it has to be passed.
 */
export async function senderFields(
  form: Form,
  context: ResolverContext,
  domains: readonly string[],
  current: { address: string | undefined; name: string | undefined },
): Promise<{ from_address: string; from_name: string }> {
  const fromAddress = await form.field<string>('from_address', {
    prompt: (value) => promptForSenderAddress(context, domains, value ?? current.address),
    fallback: () => current.address,
  })

  const fromName = await form.field<string>('from_name', {
    prompt: (value) =>
      context.ui.text({
        label: 'Sender name',
        defaultValue: value ?? current.name ?? '',
        required: true,
      }),
    fallback: () => current.name,
  })

  return { from_address: fromAddress, from_name: fromName }
}

/** Picking the domain first means the address can only ever land on a verified one. */
export async function promptForSenderAddress(
  context: ResolverContext,
  domains: readonly string[],
  previous: string | undefined,
): Promise<string> {
  const at = previous?.lastIndexOf('@') ?? -1
  const previousLocalPart = previous === undefined || at === -1 ? '' : previous.slice(0, at)
  const previousDomain = at === -1 ? undefined : previous?.slice(at + 1).toLowerCase()
  const [first = ''] = domains

  const domain =
    domains.length === 1
      ? first
      : await context.ui.select({
          label: 'Sending domain',
          options: domains.map((value) => ({ value, label: value })),
          defaultValue:
            previousDomain !== undefined && domains.includes(previousDomain)
              ? previousDomain
              : first,
        })

  const localPart = await context.ui.text({
    label: 'Sender address',
    placeholder: 'hello',
    defaultValue: previousLocalPart,
    suffix: `@${domain}`,
    required: true,
    validate: (value) => (isEmail(`${value}@${domain}`) ? undefined : 'Enter a valid address.'),
  })

  return `${localPart}@${domain}`
}

/** Loose on purpose: Cloud validates the address, and this only catches a stray `@` or space. */
const isEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
