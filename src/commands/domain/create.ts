import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { oneOf, type RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli, booleanFlag, isTrue } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { actionRequiredLabel, DomainModel } from '../../models/domain.js'
import type { Domain } from '../../models/types.js'
import {
  domainCloudflareStrategyValues,
  domainRedirectValues,
  domainVerificationMethodValues,
} from '../../api/schema.js'

type CreateDomain = RequestBody<'/environments/{environment}/domains', 'post'>

/** `none` is ours: the API has no such value, so it is the redirect left out of the body. */
const NO_REDIRECT = 'none'

const REDIRECTS = [
  { value: 'www_to_root', label: 'Redirect www to root' },
  { value: 'root_to_www', label: 'Redirect non-www to www' },
  { value: NO_REDIRECT, label: 'No redirect' },
]

/** Cloudflare's edge answers the HTTP validation before it reaches Cloud, hence the TXT note. */
const CLOUDFLARE = [
  {
    value: 'dns_proxy',
    label: 'Cloudflare DNS and Proxy',
    info: 'Ownership is verified with a TXT record.',
  },
  {
    value: 'dns',
    label: 'Cloudflare DNS only',
    info: 'Cloudflare answers DNS for the domain, proxy is turned off.',
  },
  {
    value: 'none',
    label: 'Not using Cloudflare',
    info: 'The domain does not sit behind Cloudflare.',
  },
]

export default class DomainCreate extends CloudCommand {
  static override description = 'Create a new domain'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli('domain:create', 'domain:create --name=example.com')

  static override flags = {
    name: Flags.string({ description: 'The domain name' }),
    'www-redirect': Flags.string({
      description: `The www redirect (${[...domainRedirectValues, NO_REDIRECT].join(', ')})`,
    }),
    'wildcard-enabled': booleanFlag({
      description: 'Also accept traffic for every subdomain (*.example.com)',
    }),
    'verification-method': Flags.string({
      description: `Force a verification method (${domainVerificationMethodValues.join(', ')})`,
    }),
    'allow-downtime': booleanFlag({
      description:
        'Point the domain without pre-verifying it; false pre-verifies it before traffic moves',
    }),
    'cloudflare-strategy': Flags.string({
      description: `The Cloudflare integration strategy (${domainCloudflareStrategyValues.join(', ')})`,
    }),
  }

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainCreate)
    const { ui, client, context } = await this.begin('Create Domain', flags)
    const form = this.form(ui, { flags, args })

    const environment = await resolveEnvironment(context, args.environment)

    const domain = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Domain name', defaultValue: current ?? '', required: true }),
      })

      const wwwRedirect = await form.field<string>('www_redirect', {
        prompt: (current) =>
          ui.select({
            label: 'Redirect strategy',
            options: REDIRECTS,
            defaultValue: current ?? 'www_to_root',
          }),
        fallback: () => 'www_to_root',
      })

      const wildcardEnabled = await form.field<boolean>('wildcard_enabled', {
        prompt: (current) =>
          ui.confirm({ label: 'Enable wildcard?', defaultValue: current ?? false }),
        fallback: () => false,
        parse: isTrue,
      })

      // Asked when someone is there to answer. Headless, both are left to the API unless a flag
      // names them, since it picks the strategy and the downtime from what it knows of the domain.
      const cloudflareStrategy = this.isInteractive
        ? await form.field<string>('cloudflare_strategy', {
            prompt: (current) =>
              ui.select({
                label: 'Is this domain managed by Cloudflare?',
                options: CLOUDFLARE,
                defaultValue: current ?? 'none',
                info: (option) => CLOUDFLARE.find((s) => s.value === option?.value)?.info,
              }),
          })
        : form.declare('cloudflare_strategy')

      const allowDowntime = this.isInteractive
        ? await form.field<boolean>('allow_downtime', {
            prompt: (current) =>
              ui.confirm({
                label: 'Allow brief downtime while the domain is verified?',
                defaultValue: current ?? true,
                hint: 'Answer no to pre-verify the domain before traffic moves to it.',
              }),
            parse: isTrue,
          })
        : optionalBoolean(form.declare('allow_downtime'))

      const verificationMethod = flags['verification-method']

      const body: CreateDomain = {
        name,
        wildcard_enabled: wildcardEnabled,
        ...(wwwRedirect === NO_REDIRECT
          ? {}
          : { www_redirect: narrow('www redirect', domainRedirectValues, wwwRedirect) }),
        ...(allowDowntime === undefined ? {} : { allow_downtime: allowDowntime }),
        ...(cloudflareStrategy === undefined
          ? {}
          : {
              cloudflare_strategy: narrow(
                'Cloudflare strategy',
                domainCloudflareStrategyValues,
                cloudflareStrategy,
              ),
            }),
        ...(verificationMethod === undefined
          ? {}
          : {
              verification_method: narrow(
                'verification method',
                domainVerificationMethodValues,
                verificationMethod,
              ),
            }),
      }

      return ui.spin('Creating domain...', () => this.createDomain(client, environment.id, body))
    })

    this.respond(domain)

    const action = actionRequiredLabel(domain.actionRequired)

    if (action !== null) {
      ui.warning(`Action required: ${action}.`)
    }

    ui.success(`Domain \`${domain.name}\` created.`)
  }

  protected async createDomain(
    client: CloudClient,
    environmentId: string,
    body: CreateDomain,
  ): Promise<Domain> {
    const { data } = await client.POST('/environments/{environment}/domains', {
      params: { path: { environment: environmentId } },
      body,
    })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created domain.')
    }

    return DomainModel.fromResource(data.data)
  }
}

const optionalBoolean = (raw: string | undefined): boolean | undefined =>
  raw === undefined ? undefined : isTrue(raw)

/** A flag or a prompt hands back a string; the API takes one of a fixed list. */
function narrow<T extends string>(label: string, allowed: readonly T[], value: string): T {
  const narrowed = oneOf(allowed, value)

  if (narrowed === undefined) {
    throw new CloudError(`Unknown ${label} [${value}]. Use one of: ${allowed.join(', ')}.`)
  }

  return narrowed
}
