import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchDomains } from '../../core/resolve-domain.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DomainModel, domainStatus, isPrimaryDomain } from '../../models/domain.js'

export default class DomainList extends CloudCommand {
  static override description = 'List all domains for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = [
    '<%= config.bin %> domain:list',
    '<%= config.bin %> domain:list --json --fields=id,name',
  ]

  static override jsonModel = DomainModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainList)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Domains')

    const context = { client, ui, interactive: this.isInteractive }
    const environment = await resolveEnvironment(context, args.environment)

    const domains = await ui.spin('Fetching domains...', () =>
      fetchDomains(context, environment.id),
    )

    this.emitJsonAndExit(domains)

    if (domains.length === 0) {
      ui.warning('No domains found.')
      ui.outro()

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Status', 'Primary'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Domain' }),
      rows: domains.map((domain) => [
        domain.id,
        domain.name,
        domainStatus(domain),
        isPrimaryDomain(domain) ? 'Yes' : 'No',
      ]),
    })

    ui.outro()

    if (chosen !== null) {
      const domain = domains[chosen]

      if (domain !== undefined) {
        await this.config.runCommand('domain:get', [domain.id])
      }
    }
  }
}
