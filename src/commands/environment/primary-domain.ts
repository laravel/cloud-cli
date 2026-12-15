import { Args, Flags } from '@oclif/core'
import { allOf } from '@laravel/baton/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { fetchDomains, resolveDomain } from '../../core/resolve-domain.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Domain, Environment } from '../../models/types.js'
import { cloud } from '../../core/laravel-cli.js'

export default class EnvironmentPrimaryDomain extends CloudCommand {
  static override description = "Set or clear an environment's primary domain"

  static override aliases = ['env:primary-domain']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:primary-domain production --domain=example.com',
    'environment:primary-domain production --clear',
  )

  static override flags = {
    domain: Flags.string({
      description: 'The domain ID or name to make primary',
      exclusive: ['clear'],
    }),
    clear: Flags.boolean({
      description: 'Clear the primary domain; the domain stays attached',
      exclusive: ['domain'],
    }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentPrimaryDomain)
    const { ui, client, context } = await this.begin('Update Primary Domain', flags)

    const environment = await resolveEnvironment(context, args.environment)
    const current = environment.primaryDomainId

    const domain =
      flags.clear === true
        ? null
        : flags.domain === undefined
          ? await this.pick(context, environment)
          : await resolveDomain(context, flags.domain, { environment })

    if ((domain?.id ?? null) === current) {
      this.respond(environment)

      ui.warning(
        domain === null
          ? `Environment \`${environment.name}\` has no primary domain.`
          : `\`${domain.name}\` is already the primary domain of \`${environment.name}\`.`,
      )

      return
    }

    // Re-fetched, since neither response carries the relationships the model reads.
    const updated = await ui.spin(
      domain === null ? 'Clearing primary domain...' : 'Setting primary domain...',
      async () => {
        const params = { path: { environment: environment.id } }

        await (domain === null
          ? client.DELETE('/environments/{environment}/primary-domain', { params })
          : client.PUT('/environments/{environment}/primary-domain', {
              params,
              body: { domain_id: domain.id },
            }))

        return resolveEnvironment({ client, ui, interactive: false }, environment.id, {
          announce: false,
        })
      },
    )

    this.respond(updated)

    ui.success(
      domain === null
        ? `Primary domain of environment \`${updated.name}\` cleared.`
        : `Primary domain of environment \`${updated.name}\` set to \`${domain.name}\`.`,
    )
  }

  /**
   * Only a root domain can be primary, so the rest are not offered. The empty option clears.
   * Cloud also wants it verified and not redirecting, which it says in a 422 if not.
   */
  async pick(context: ResolverContext, environment: Environment): Promise<Domain | null> {
    const { ui } = context

    if (!this.isInteractive) {
      throw new CloudError('Provide a domain with `--domain`, or pass `--clear`.', {
        code: 'invalid_usage',
      })
    }

    const current = environment.primaryDomainId

    const domains = (
      await ui.spin('Fetching domains...', () =>
        allOf((page) => fetchDomains(context, environment.id, page), 'domains'),
      )
    ).filter((domain) => domain.type === 'root')

    const options = [
      ...(current === null ? [] : [{ value: '', label: '— None —' }]),
      ...domains.map((domain) => ({
        value: domain.id,
        label: domain.id === current ? `${domain.name} (current)` : domain.name,
      })),
    ]

    const [first] = options

    if (first === undefined) {
      throw new CloudError(
        `Environment \`${environment.name}\` has no root domains to make primary. Add one with \`${cloud()} domain:create\`.`,
      )
    }

    const chosen = await ui.select({
      label: 'Primary domain',
      options,
      defaultValue: current ?? first.value,
    })

    return domains.find((domain) => domain.id === chosen) ?? null
  }
}
