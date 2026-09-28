import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import type { Secret } from '../../models/types.js'
import type { Page } from '@laravel/nib/contract'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { SecretModel } from '../../models/secret.js'
import { dateTime } from '../../core/format.js'

export default class EnvironmentSecretList extends CloudCommand {
  static override description = 'List the secrets attached to an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli('environment-secret:list', 'environment-secret:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = SecretModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentSecretList)
    const { ui, client, context } = await this.begin('Environment Secrets', flags)
    const environment = await resolveEnvironment(context, args.environment)

    // The environment carries its secrets as an include; there is no endpoint of their own, and an
    // include is never paged, so this is the only page there is.
    const fetchPage = async (): Promise<Page<Secret>> => {
      const { data } = await client.GET('/environments/{environment}', {
        params: { path: { environment: environment.id }, query: { include: ['secrets'] } },
      })

      const items = (data?.included ?? [])
        .filter((resource) => resource.type === 'secrets')
        .map((resource) => SecretModel.fromResource(resource))

      return { items, last: true, total: items.length }
    }

    await this.browse(ui, fetchPage, {
      label: 'Secret',
      fetching: 'Fetching secrets...',
      empty: 'No secrets attached to this environment.',
      id: (secret) => secret.id,
      columns: {
        headers: ['ID', 'Name', 'Notes', 'Created At'],
        row: (secret) => [secret.key, secret.notes ?? '—', dateTime(secret.createdAt) ?? '—'],
      },
    })
  }
}
