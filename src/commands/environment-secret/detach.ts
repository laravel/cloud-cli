import { Args, Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { fetchAttachedSecrets } from '../../core/resolve-secret.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment, Secret } from '../../models/types.js'
import { cloud } from '../../core/laravel-cli.js'

export default class EnvironmentSecretDetach extends CloudCommand {
  static override description = 'Detach secrets from an environment without deleting them'

  /** The secrets are variadic, so the parser has to stop counting positionals. */
  static override strict = false

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
    secrets: Args.string({ description: 'The secret IDs to detach' }),
  }

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override examples = cli(
    'environment-secret:detach',
    'environment-secret:detach production scrt-… --force',
  )

  static override jsonModel = EnvironmentModel

  static override aliases = ['secret:detach']

  async run(): Promise<void> {
    const { argv, args, flags } = await this.parse(EnvironmentSecretDetach)
    const { ui, context } = await this.begin('Detach Secrets', flags)
    const environment = await resolveEnvironment(context, args.environment)

    const attached = await ui.spin('Fetching secrets...', () =>
      fetchAttachedSecrets(context, environment.id),
    )

    if (attached.length === 0) {
      throw new CloudError(`No secrets attached to environment \`${environment.name}\`.`)
    }

    // Everything after the environment, since `strict = false` puts every positional in `argv`.
    const identifiers = argv.slice(1).filter((value): value is string => typeof value === 'string')
    const secrets = await this.resolveSecrets(context, attached, identifiers)
    const keys = secrets.map((secret) => `\`${secret.key}\``).join(', ')

    await this.confirmDestructive(
      ui,
      `Detach ${keys} from environment \`${environment.name}\`? The secrets are kept.`,
    )

    const detached = await ui.spin('Detaching secrets...', async () => {
      let latest: Environment | null = null

      // One request per secret: the endpoint detaches a single one.
      for (const secret of secrets) {
        latest = await detach(context, environment.id, secret.id)
      }

      return latest
    })

    if (detached !== null) {
      this.respond(detached)
    }

    ui.success(`Secrets ${keys} detached.`)
  }

  private async resolveSecrets(
    context: ResolverContext,
    attached: readonly Secret[],
    identifiers: readonly string[],
  ): Promise<Secret[]> {
    if (identifiers.length === 0) {
      return this.selectSecrets(context, attached)
    }

    const chosen = new Map<string, Secret>()

    for (const identifier of identifiers) {
      // Only ids are accepted: secret names are not unique within an organization.
      const secret = attached.find((candidate) => candidate.id === identifier)

      if (secret === undefined) {
        throw new CloudError(
          `Secret ${identifier} is not attached to this environment. Run \`${cloud()} environment-secret:list --json\` to see the attached secret IDs.`,
        )
      }

      chosen.set(secret.id, secret)
    }

    return [...chosen.values()]
  }

  private async selectSecrets(
    context: ResolverContext,
    attached: readonly Secret[],
  ): Promise<Secret[]> {
    if (!this.isInteractive) {
      throw new CloudError(
        `At least one secret is required. Provide secret IDs as arguments. Attached secrets: ${attached.map((secret) => secret.id).join(', ')}.`,
      )
    }

    // Names are not unique, so each option carries its id.
    const selected = await context.ui.multiselect({
      label: 'Secrets',
      options: attached.map((secret) => ({
        value: secret.id,
        label: `${secret.key} (${secret.id})`,
      })),
      required: true,
    })

    return attached.filter((secret) => selected.includes(secret.id))
  }
}

async function detach(
  context: ResolverContext,
  environmentId: string,
  secretId: string,
): Promise<Environment> {
  const { data } = await context.client.DELETE('/environments/{environment}/secrets/{secret}', {
    params: { path: { environment: environmentId, secret: secretId } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the environment.')
  }

  return EnvironmentModel.fromResource(sameResource(data.data), data.included)
}
