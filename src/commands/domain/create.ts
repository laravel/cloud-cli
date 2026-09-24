import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { CloudError } from '../../core/errors.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DomainModel } from '../../models/domain.js'
import type { Domain } from '../../models/types.js'
import { booleanFlag, isTrue } from '../../core/booleans.js'
import { domainRedirectValues } from '../../api/schema.js'

type CreateDomain = components['schemas']['CreateDomainRequest']

const REDIRECTS = [
  { value: 'www_to_root', label: 'Redirect www to root' },
  { value: 'root_to_www', label: 'Redirect non-www to www' },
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
      description: `The redirect strategy (${domainRedirectValues.join(', ')})`,
    }),
    'wildcard-enabled': booleanFlag({
      description: 'Also accept traffic for every subdomain (*.example.com)',
    }),
    'verification-method': Flags.string({
      description: 'Force a verification method (pre_verification, real_time)',
    }),
    'allow-downtime': booleanFlag({
      description:
        'Point the domain without pre-verifying it; false pre-verifies it before traffic moves',
    }),
    'cloudflare-strategy': Flags.string({
      description: 'The Cloudflare integration strategy (dns_proxy, dns, none)',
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

      const cloudflareStrategy = await form.field<string>('cloudflare_strategy', {
        prompt: (current) =>
          ui.select({
            label: 'Is this domain managed by Cloudflare?',
            options: CLOUDFLARE,
            defaultValue: current ?? 'none',
            info: (option) => CLOUDFLARE.find((s) => s.value === option?.value)?.info,
          }),
        fallback: () => 'none',
      })

      const allowDowntime = await form.field<boolean>('allow_downtime', {
        prompt: (current) =>
          ui.confirm({
            label: 'Allow brief downtime while the domain is verified?',
            defaultValue: current ?? true,
            hint: 'Answer no to pre-verify the domain before traffic moves to it.',
          }),
        fallback: () => true,
        parse: isTrue,
      })

      return ui.spin('Creating domain...', () =>
        this.createDomain(client, environment.id, {
          name,
          www_redirect: wwwRedirect,
          wildcard_enabled: wildcardEnabled,
          allow_downtime: allowDowntime,
          cloudflare_strategy: cloudflareStrategy,
          ...(flags['verification-method'] === undefined
            ? {}
            : { verification_method: flags['verification-method'] }),
        } as CreateDomain),
      )
    })

    this.emitJsonAndExit(domain)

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
