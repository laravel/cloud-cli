import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { SecretModel } from '../../models/secret.js'
import { dateTime } from '../../core/format.js'

export default class EnvironmentSecretList extends CloudCommand {
  static override description = 'List the secrets attached to an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> environment-secret:list',
    '<%= config.bin %> environment-secret:list --json',
  ]

  static override jsonModel = SecretModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentSecretList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Environment Secrets')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const environment = await resolveEnvironment(context, args.environment)

    // The environment carries its secrets as an include; there is no endpoint of their own.
    const secrets = await ui.spin('Fetching secrets...', async () => {
      const { data } = await client.GET('/environments/{environment}', {
        params: { path: { environment: environment.id }, query: { include: ['secrets'] } },
      })

      return (data?.included ?? [])
        .filter((resource) => resource.type === 'secrets')
        .map((resource) => SecretModel.fromResource(resource))
    })

    this.emitJsonAndExit(secrets)

    if (secrets.length === 0) {
      ui.warning('No secrets attached to this environment.')

      return
    }

    await ui.dataTable({
      headers: ['ID', 'Name', 'Notes', 'Created At'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Secret' }),
      rows: secrets.map((secret) => [
        secret.id,
        secret.key,
        secret.notes ?? '—',
        dateTime(secret.createdAt) ?? '—',
      ]),
    })
  }
}
