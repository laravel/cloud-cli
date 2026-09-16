import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDeployment } from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DeploymentModel, deploymentStatusLabel } from '../../models/deployment.js'
import type { Deployment } from '../../models/types.js'
import type { DataListEntry } from '../../ui/components/DataList.js'
import { timestamp } from '../../core/format.js'

export default class DeploymentGet extends CloudCommand {
  static override description = 'Get deployment details'

  static override args = {
    deployment: Args.string({ description: 'The deployment ID' }),
  }

  static override examples = [
    '<%= config.bin %> deployment:get',
    '<%= config.bin %> deployment:get dep-9f02f903-… --json',
  ]

  static override jsonModel = DeploymentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeploymentGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Deployment Details')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const deployment = await resolveDeployment(context, args.deployment)

    this.emitJsonAndExit(deployment)

    // The deployment carries a summary of its environment; the repository lives on the
    // application above it, and the commit and branch links are built from that.
    const environment = await resolveEnvironment(context, deployment.environment?.id ?? undefined, {
      announce: false,
    })

    ui.dataList(
      await this.describe(deployment, environment.application?.repositoryFullName ?? null),
    )
  }

  protected async describe(
    deployment: Deployment,
    repository: string | null,
  ): Promise<DataListEntry[]> {
    const { branchUrl, commitUrl } = await import('../../core/source-providers.js')

    return [
      ['Status', deploymentStatusLabel(deployment.status)],
      ['ID', deployment.id],
      [
        'Branch',
        repository === null
          ? deployment.branchName
          : await branchUrl(repository, deployment.branchName),
      ],
      [
        'Commit',
        repository === null || deployment.commitHash === null
          ? (deployment.commitHash ?? '—')
          : await commitUrl(repository, deployment.commitHash),
      ],
      ['Message', deployment.commitMessage],
      ['Author', deployment.commitAuthor ?? '—'],
      ['Started At', timestamp(deployment.startedAt)],
      ['Finished At', timestamp(deployment.finishedAt)],
      ['Duration', duration(deployment)],
      ['Failure Reason', deployment.failureReason],
    ]
  }
}

/** `%I:%S` — minutes and seconds, both padded, as `CarbonInterval::format` gives. */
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
