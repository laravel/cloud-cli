import { Args, Flags } from '@oclif/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand } from '../../core/cloud-command.js'
import { startRollback, watchDeployment } from '../../core/deployments.js'
import { CloudError } from '../../core/errors.js'
import { duration } from '../../core/format.js'
import {
  fetchDeployment,
  fetchDeployments,
  fetchFailedStep,
} from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { resolveApplication } from '../../core/resolvers.js'
import { failedStepJson } from '../../models/deployment-logs.js'
import {
  deploymentHasFailed,
  deploymentMonitorLabel,
  deploymentSeconds,
} from '../../models/deployment.js'
import type { Deployment, Environment } from '../../models/types.js'

export default class DeployRollback extends CloudCommand {
  static override description = 'Roll an environment back to an earlier deployment'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name of the environment to roll back' }),
  }

  static override examples = cli(
    'deploy:rollback my-app production',
    'deploy:rollback my-app production --to=depl-9f02f903-…',
    'deploy:rollback my-app production --force -n',
  )

  static override flags = {
    to: Flags.string({
      description: 'The deployment ID to roll back to (default: the last one that can be used)',
    }),
    'no-wait': Flags.boolean({ description: 'Start the rollback and return immediately' }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeployRollback)
    const { ui, client, context } = await this.begin('Roll Back Deployment', flags)

    const application = await resolveApplication(context, args.application)
    const environment = await resolveEnvironment(context, args.environment, { application })
    const target = await ui.spin('Finding the deployment to roll back to...', () =>
      findTarget(context, environment, flags.to),
    )

    if (flags.force !== true) {
      ui.warning('Database migrations are not reversed.')
    }

    const commit =
      target.commitHash === null ? '' : ` (commit \`${target.commitHash.slice(0, 7)}\`)`

    await this.confirmDestructive(
      ui,
      `Roll back \`${environment.name}\` to deployment \`${target.id}\`${commit}?`,
    )

    const started = await ui.spin('Starting rollback...', () => startRollback(client, target.id))
    const rollback = { deployment_id: started.id, rolled_back_to: target.id }

    if (flags['no-wait'] === true) {
      this.respond({ ...rollback, status: started.status })

      ui.success(`Rollback \`${started.id}\` started.`)

      return
    }

    this.emitJson({ ...rollback, status: 'initiated', timestamp: now() })

    const finished = await watchDeployment(ui, client, started, (latest, label) =>
      this.emitJson({ status: latest.status, message: label, timestamp: now() }),
    )

    if (deploymentHasFailed(finished)) {
      const reason = finished.failureReason ?? 'no reason given'

      if (this.jsonEnabled()) {
        this.emitJson({
          ...rollback,
          status: 'failed',
          failure_reason: finished.failureReason,
          failed_step: failedStepJson(await fetchFailedStep(context, finished.id)),
        })
      }

      throw new CloudError(
        `Rollback failed: ${reason}. See \`cloud deployment:logs ${finished.id}\`.`,
        { code: 'command_failed' },
      )
    }

    if (finished.status === 'cancelled') {
      throw new CloudError(`Rollback \`${finished.id}\` was canceled.`, { code: 'command_failed' })
    }

    this.respond({
      ...rollback,
      status: finished.status,
      message: deploymentMonitorLabel(finished.status),
      timestamp: now(),
      duration: duration(deploymentSeconds(finished)),
      url: environment.url,
    })

    ui.success(`Environment \`${environment.name}\` rolled back to \`${target.id}\`.`)
  }
}

async function findTarget(
  context: ResolverContext,
  environment: Environment,
  id: string | undefined,
): Promise<Deployment> {
  if (id === undefined) {
    const { items } = await fetchDeployments(context, environment.id)
    const latest = items.find((deployment) => deployment.isRollbackTarget)

    if (latest === undefined) {
      throw new CloudError(`\`${environment.name}\` has no deployment to roll back to.`, {
        code: 'resource_not_found',
      })
    }

    return latest
  }

  const deployment = await fetchDeployment(context, id)

  // The rollback endpoint only takes the deployment, so nothing else stops an ID from another environment.
  if (deployment === null || deployment.environment?.id !== environment.id) {
    throw new CloudError(`\`${environment.name}\` has no deployment \`${id}\`.`, {
      code: 'resource_not_found',
    })
  }

  return deployment
}

const now = (): number => Math.floor(Date.now() / 1000)
