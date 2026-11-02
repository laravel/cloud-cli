import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { duration } from '../../core/format.js'
import { fetchDeploymentLogs, resolveDeployment } from '../../core/resolve-deployment.js'
import {
  DeploymentLogsModel,
  stepStatusLabel,
  stepTitle,
  type DeploymentPhase,
} from '../../models/deployment-logs.js'
import type { DeploymentLogPhase, DeploymentLogStep } from '../../models/types.js'
import type { OutputStep } from '../../ui/output.js'

export default class DeploymentLogs extends CloudCommand {
  static override description = 'View the build and deploy logs of a deployment'

  static override args = {
    deployment: Args.string({ description: 'The deployment ID' }),
  }

  static override examples = cli('deployment:logs', 'deployment:logs depl-9f02f903-… --json')

  static override jsonModel = DeploymentLogsModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeploymentLogs)
    const { ui, context } = await this.begin('Deployment Logs', flags)

    const deployment = await resolveDeployment(context, args.deployment)
    const logs = await ui.spin('Fetching deployment logs...', () =>
      fetchDeploymentLogs(context, deployment.id),
    )

    this.respond(logs)

    if (!logs.build.available && !logs.deploy.available) {
      ui.info('No logs yet. The build has not started writing them.')

      return
    }

    ui.outputs([...phaseSteps('build', logs.build), ...phaseSteps('deploy', logs.deploy)])

    for (const [label, phase] of [
      ['Build', logs.build],
      ['Deploy', logs.deploy],
    ] as const) {
      if (!phase.available) {
        ui.info(`${label} logs are not available.`)
      }
    }
  }
}

/**
 * A box per step, in order, with its output in the body. The phase leads the title because the
 * step names alone do not say which half of the deployment they belong to, and the box's glyph
 * carries the outcome, which is why only a step that did not finish names its status.
 */
function phaseSteps(phase: DeploymentPhase, logs: DeploymentLogPhase): OutputStep[] {
  if (!logs.available) {
    return []
  }

  return logs.steps.map((step) => ({
    title: stepTitle(phase, step.description),
    output: step.output ?? '',
    state: stateOf(step),
    ...footerOf(step),
  }))
}

const stateOf = (step: DeploymentLogStep): OutputStep['state'] =>
  step.status === 'finished' ? 'success' : step.status === 'failed' ? 'failure' : 'idle'

function footerOf(step: DeploymentLogStep): { footer?: string } {
  // Cloud sends a negative duration when it does not know one.
  if (step.durationMs !== null && step.durationMs >= 0) {
    return { footer: duration(step.durationMs / 1000) }
  }

  return step.status === 'finished' || step.status === 'failed'
    ? {}
    : { footer: stepStatusLabel(step.status) }
}
