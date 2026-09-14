import { CloudCommand } from '../../core/cloud-command.js'
import { announceOrganization } from '../../core/resolvers.js'
import { SecretModel } from '../../models/secret.js'
import type { Secret } from '../../models/types.js'

export default class SecretList extends CloudCommand {
  static override description = 'List secrets'

  static override examples = [
    '<%= config.bin %> secret:list',
    '<%= config.bin %> secret:list --json',
  ]

  static override jsonModel = SecretModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(SecretList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Secrets')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    await announceOrganization(context)

    const secrets = await ui.spin('Fetching secrets...', async (): Promise<Secret[]> => {
      const { data } = await client.GET('/secrets')

      return (data?.data ?? []).map((resource) => SecretModel.fromResource(resource))
    })

    this.emitJsonAndExit(secrets)

    if (secrets.length === 0) {
      ui.warning('No secrets found.')
      ui.outro()

      return
    }

    await ui.dataTable({
      headers: ['ID', 'Name', 'Notes', 'Created At'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Secret' }),
      rows: secrets.map((secret) => [
        secret.id,
        secret.key,
        secret.notes ?? '—',
        secret.createdAt ?? '—',
      ]),
    })

    ui.outro()
  }
}
