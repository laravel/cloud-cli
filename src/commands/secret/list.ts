import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { announceOrganization } from '../../core/resolvers.js'
import { SecretModel } from '../../models/secret.js'
import type { Secret } from '../../models/types.js'
import { SECRET_COLUMNS } from '../../core/resolve-secret.js'

export default class SecretList extends CloudCommand {
  static override description = 'List secrets'

  static override examples = cli('secret:list', 'secret:list --json')

  static override jsonModel = SecretModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(SecretList)
    const { ui, client, context } = await this.begin('Secrets', flags)

    await announceOrganization(context)

    const secrets = await ui.spin('Fetching secrets...', async (): Promise<Secret[]> => {
      const { data } = await client.GET('/secrets')

      return (data?.data ?? []).map((resource) => SecretModel.fromResource(resource))
    })

    await this.browse(ui, secrets, {
      label: 'Secret',
      empty: 'No secrets found.',
      id: (secret) => secret.id,
      columns: SECRET_COLUMNS,
    })
  }
}
