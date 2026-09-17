import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchAll } from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DeploymentModel, deploymentStatusLabel } from '../../models/deployment.js'
import { dateTime } from '../../core/format.js'

export default class DeploymentList extends CloudCommand {
  static override description = 'List all deployments for an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = cli(
    'deployment:list',
    'deployment:list env-9f02f903-… --json --fields=id,status',
  )

  static override jsonModel = DeploymentModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeploymentList)
    const { ui, context } = await this.begin('Deployments', flags)

    const environment = await resolveEnvironment(context, args.environment)

    const deployments = await ui.spin('Fetching deployments...', () =>
      fetchAll(context, environment.id),
    )

    await this.browse(ui, deployments, {
      label: 'Deployment',
      empty: 'No deployments found.',
      id: (deployment) => deployment.id,
      columns: {
        headers: ['ID', 'Status', 'Branch', 'Commit', 'Started'],
        row: (deployment) => [
          deploymentStatusLabel(deployment.status),
          deployment.branchName,
          deployment.commitHash === null ? 'N/A' : deployment.commitHash.slice(0, 7),
          dateTime(deployment.startedAt) ?? '—',
        ],
      },
      opens: 'deployment:get',
      describe: (row) => ({ value: row[0] ?? '', info: row[4] }),
    })
  }
}
