import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import type { Secret } from '../../models/types.js'
import type { Page } from '@laravel/baton/core'
import { listFlags, cli } from '@laravel/baton/oclif'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { fetchAttachedSecrets } from '../../core/resolve-secret.js'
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

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentSecretList)
    const { ui, context } = await this.begin('Environment Secrets', flags)
    const environment = await resolveEnvironment(context, args.environment)

    const fetchPage = async (): Promise<Page<Secret>> => {
      const items = await fetchAttachedSecrets(context, environment.id)

      return { items, last: true, total: items.length }
    }

    await this.browse(ui, fetchPage, {
      label: 'Secret',
      fetching: 'Fetching secrets...',
      empty: 'No secrets attached to this environment.',
      id: (secret) => secret.id,
      columns: {
        headers: ['ID', 'Name', 'Notes', 'Created At'],
        row: (secret) => [
          secret.id,
          secret.key,
          secret.notes ?? '—',
          dateTime(secret.createdAt) ?? '—',
        ],
      },
    })
  }
}
