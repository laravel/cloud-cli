import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchAll } from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DeploymentModel, deploymentStatusLabel } from '../../models/deployment.js'
import { dateTime } from '../../core/format.js'

export default class DeploymentList extends CloudCommand {
  static override description = 'List all deployments for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = [
    '<%= config.bin %> deployment:list',
    '<%= config.bin %> deployment:list env-9f02f903-… --json --fields=id,status',
  ]

  static override jsonModel = DeploymentModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeploymentList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Deployments')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const environment = await resolveEnvironment(context, args.environment)

    const deployments = await ui.spin('Fetching deployments...', () =>
      fetchAll(context, environment.id),
    )

    this.emitJsonAndExit(deployments)

    if (deployments.length === 0) {
      ui.warning('No deployments found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Status', 'Branch', 'Commit', 'Started'],
      describe: (row) => ({ value: row[0] ?? '', info: row[4], title: 'Deployment' }),
      rows: deployments.map((deployment) => [
        deployment.id,
        deploymentStatusLabel(deployment.status),
        deployment.branchName,
        deployment.commitHash === null ? 'N/A' : deployment.commitHash.slice(0, 7),
        dateTime(deployment.startedAt) ?? '—',
      ]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const deployment = deployments[chosen]

      if (deployment !== undefined) {
        await this.config.runCommand('deployment:get', [deployment.id])
      }
    }
  }
}
