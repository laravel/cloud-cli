import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DomainModel } from '../../models/domain.js'
import type { Domain } from '../../models/types.js'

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
    info: 'Cloudflare answers DNS for the domain, with the proxy turned off.',
  },
  {
    value: 'none',
    label: 'Not using Cloudflare',
    info: 'The domain does not sit behind Cloudflare.',
  },
]

const asBoolean = (raw: string): boolean => raw === 'true' || raw === '1'

export default class DomainCreate extends CloudCommand {
  static override description = 'Create a new domain'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> domain:create',
    '<%= config.bin %> domain:create --name=example.com',
  ]

  static override flags = {
    name: Flags.string({ description: 'The domain name' }),
    'www-redirect': Flags.string({ description: 'The redirect strategy' }),
    'wildcard-enabled': Flags.string({ description: 'Whether to enable wildcard' }),
    'verification-method': Flags.string({
      description: 'Force a verification method (pre_verification, real_time)',
    }),
    'allow-downtime': Flags.string({
      description: 'Allow downtime while the domain is verified',
    }),
    'cloudflare-strategy': Flags.string({
      description: 'The Cloudflare integration strategy (dns_proxy, dns, none)',
    }),
  }

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Creating Domain')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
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
          ui.confirm({ label: 'Enable wildcard', defaultValue: current ?? false }),
        fallback: () => false,
        parse: asBoolean,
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
            label: 'Allow brief downtime while the domain is verified',
            defaultValue: current ?? true,
            hint: 'Answer no to pre-verify the domain before traffic moves to it.',
          }),
        fallback: () => true,
        parse: asBoolean,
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

    ui.success(`Domain created: ${domain.name}`)
    ui.outro()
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
