import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveDeployment } from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DeploymentModel, deploymentStatusLabel } from '../../models/deployment.js'
import type { Deployment } from '../../models/types.js'
import type { DetailEntry } from '@laravel/baton/components'
import { timestamp } from '../../core/format.js'

export default class DeploymentGet extends CloudCommand {
  static override description = 'Get deployment details'

  static override args = {
    deployment: Args.string({ description: 'The deployment ID' }),
  }

  static override examples = cli('deployment:get', 'deployment:get depl-9f02f903-… --json')

  static override jsonModel = DeploymentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeploymentGet)
    const { ui, context } = await this.begin('Deployment Details', flags)

    const deployment = await resolveDeployment(context, args.deployment)

    this.respond(deployment)

    // The deployment carries a summary of its environment; the repository lives on the
    // application above it, and the commit and branch links are built from that.
    const environment = await resolveEnvironment(context, deployment.environment?.id ?? undefined, {
      announce: false,
    })

    ui.details(await this.describe(deployment, environment.application?.repositoryFullName ?? null))
  }

  protected async describe(
    deployment: Deployment,
    repository: string | null,
  ): Promise<DetailEntry[]> {
    const { branchUrl, commitUrl } = await import('../../core/source-providers.js')

    return [
      { label: 'Status', value: deploymentStatusLabel(deployment.status) },
      { label: 'ID', value: deployment.id },
      {
        label: 'Branch',
        value:
          repository === null
            ? deployment.branchName
            : await branchUrl(repository, deployment.branchName),
      },
      {
        label: 'Commit',
        value:
          repository === null || deployment.commitHash === null
            ? (deployment.commitHash ?? '—')
            : await commitUrl(repository, deployment.commitHash),
      },
      { label: 'Message', value: deployment.commitMessage },
      { label: 'Author', value: deployment.commitAuthor ?? '—' },
      { label: 'Initiated By', value: deployment.initiator?.name ?? '—' },
      { label: 'Started At', value: timestamp(deployment.startedAt) },
      { label: 'Finished At', value: timestamp(deployment.finishedAt) },
      { label: 'Duration', value: duration(deployment) },
      { label: 'Failure Reason', value: deployment.failureReason },
      { label: 'Rollback Target', value: deployment.isRollbackTarget ? 'Yes' : 'No' },
    ]
  }
}

function duration(deployment: Deployment): string {
  if (deployment.startedAt === null || deployment.finishedAt === null) {
    return '—'
  }

  const seconds = Math.max(
    0,
    Math.round((Date.parse(deployment.finishedAt) - Date.parse(deployment.startedAt)) / 1000),
  )

  const minutes = Math.floor(seconds / 60)

  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}
