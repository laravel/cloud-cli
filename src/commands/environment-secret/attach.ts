import { Args } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { fetchSecrets } from '../../core/resolve-secret.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment, Secret } from '../../models/types.js'
import { allOf } from '@laravel/baton/core'
import { cloud } from '../../core/laravel-cli.js'

export default class EnvironmentSecretAttach extends CloudCommand {
  static override description = 'Attach secrets to an environment'

  /** The secrets are variadic, so the parser has to stop counting positionals. */
  static override strict = false

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
    secrets: Args.string({ description: 'The secret IDs to attach' }),
  }

  static override examples = cli(
    'environment-secret:attach',
    'environment-secret:attach production scrt-… scrt-…',
  )

  static override jsonModel = EnvironmentModel

  static override aliases = ['secret:attach']

  async run(): Promise<void> {
    const { argv, args, flags } = await this.parse(EnvironmentSecretAttach)
    const { ui, context } = await this.begin('Attach Secrets', flags)
    const environment = await resolveEnvironment(context, args.environment)

    // Everything after the environment, since `strict = false` puts every positional in `argv`.
    const identifiers = argv.slice(1).filter((value): value is string => typeof value === 'string')
    const secrets = await this.resolveSecrets(context, identifiers)

    const attached = await ui.spin('Attaching secrets...', () =>
      attach(
        context,
        environment.id,
        secrets.map((secret) => secret.id),
      ),
    )

    this.respond(attached)

    ui.success(`Secrets ${secrets.map((secret) => `\`${secret.key}\``).join(', ')} attached.`)
  }

  private async resolveSecrets(
    context: ResolverContext,
    identifiers: readonly string[],
  ): Promise<Secret[]> {
    const { ui } = context
    const secrets = await ui.spin('Fetching secrets...', () =>
      allOf((page) => fetchSecrets(context, page), 'secrets'),
    )

    if (secrets.length === 0) {
      throw new CloudError(`No secrets found. Create one with \`${cloud()} secret:create\`.`)
    }

    if (identifiers.length === 0) {
      return this.selectSecrets(context, secrets)
    }

    const chosen = new Map<string, Secret>()

    for (const identifier of identifiers) {
      // Only ids are accepted: secret names are not unique within an organization.
      const secret = secrets.find((candidate) => candidate.id === identifier)

      if (secret === undefined) {
        throw new CloudError(
          `Unable to resolve secret: ${identifier}. Provide a secret ID; run \`${cloud()} secret:list --json\` to see them.`,
        )
      }

      chosen.set(secret.id, secret)
    }

    return [...chosen.values()]
  }

  private async selectSecrets(
    context: ResolverContext,
    secrets: readonly Secret[],
  ): Promise<Secret[]> {
    if (!this.isInteractive) {
      throw new CloudError(
        `At least one secret is required. Provide secret IDs as arguments. Available secrets: ${secrets.map((secret) => secret.id).join(', ')}.`,
      )
    }

    // Names are not unique, so each option carries its id.
    const selected = await context.ui.multiselect({
      label: 'Secrets',
      options: secrets.map((secret) => ({
        value: secret.id,
        label: `${secret.key} (${secret.id})`,
      })),
      required: true,
    })

    return secrets.filter((secret) => selected.includes(secret.id))
  }
}

async function attach(
  context: ResolverContext,
  environmentId: string,
  secrets: readonly string[],
): Promise<Environment> {
  const { data } = await context.client.POST('/environments/{environment}/secrets', {
    params: { path: { environment: environmentId } },
    body: { secrets: [...secrets] },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the environment.')
  }

  return EnvironmentModel.fromResource(sameResource(data.data), data.included)
}
