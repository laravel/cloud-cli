import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { announceOrganization } from '../../core/resolvers.js'
import { SecretModel } from '../../models/secret.js'
import { fetchSecrets, SECRET_COLUMNS } from '../../core/resolve-secret.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { pathsSecretsGetParametersQuerySortValues as SORTS } from '../../api/schema.js'
import { oneOf } from '../../api/requests.js'
import { Flags } from '@oclif/core'

export default class SecretList extends CloudCommand {
  static override description = 'List secrets'

  static override examples = cli('secret:list', 'secret:list --json')

  static override flags = {
    ...listFlags,
    key: filterFlag('key'),
    sort: Flags.string({ description: `Sort order (${SORTS.join(', ')})` }),
  }

  static override jsonModel = SecretModel

  async run(): Promise<void> {
    const { flags } = await this.parse(SecretList)
    const { ui, context } = await this.begin('Secrets', flags)

    const key = filterValue('key', flags.key)
    const sort = oneOf(SORTS, filterValue('sort', flags.sort, SORTS))

    await announceOrganization(context)

    await this.browse(
      ui,
      (page, search) => fetchSecrets(context, page, { key: search ?? key, sort }),
      {
        label: 'Secret',
        fetching: 'Fetching secrets...',
        filtersByName: true,
        empty: 'No secrets found.',
        id: (secret) => secret.id,
        columns: SECRET_COLUMNS,
      },
    )
  }
}
