import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { announceOrganization } from '../../core/resolvers.js'
import { SecretModel } from '../../models/secret.js'
import { fetchSecrets, SECRET_COLUMNS } from '../../core/resolve-secret.js'

export default class SecretList extends CloudCommand {
  static override description = 'List secrets'

  static override examples = cli('secret:list', 'secret:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = SecretModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(SecretList)
    const { ui, context } = await this.begin('Secrets', flags)

    await announceOrganization(context)

    await this.browse(ui, (page, key) => fetchSecrets(context, page, key), {
      label: 'Secret',
      fetching: 'Fetching secrets...',
      filtersByName: true,
      empty: 'No secrets found.',
      id: (secret) => secret.id,
      columns: SECRET_COLUMNS,
    })
  }
}
