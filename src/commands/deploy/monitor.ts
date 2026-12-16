import { Args, Flags } from '@oclif/core'
import { setTimeout as sleep } from 'node:timers/promises'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { duration } from '../../core/format.js'
import { notify } from '../../core/notify.js'
import { STATUS_POLL_MS } from '../../core/polling.js'
import {
  fetchDeployment,
  fetchDeployments,
  fetchFailedStep,
} from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { resolveApplication } from '../../core/resolvers.js'
import { failedStepJson, type FailedStep } from '../../models/deployment-logs.js'
import { siteUrl } from '../../models/environment.js'
import {
  deploymentHasFailed,
  deploymentIsFinished,
  deploymentMonitorLabel,
  deploymentSeconds,
} from '../../models/deployment.js'
import type { Deployment, Environment } from '../../models/types.js'
import type { FinishedDeployment, Poll, RunningDeployment } from '../../ui/output.js'
import { CloudError } from '../../core/errors.js'
import { cloud } from '../../core/laravel-cli.js'

/** How long to sit with nothing happening before giving up, headless or not. */
const GIVE_UP_SECONDS = 300

export default class DeployMonitor extends CloudCommand {
  static override description = 'Monitor application deployments to Laravel Cloud'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name of the environment to monitor' }),
  }

  static override examples = cli(
    'deploy:monitor',
    'deploy:monitor my-app production',
    'deploy:monitor --timeout=60',
  )

  /**
   * A watch that runs unattended wants to say how long it is prepared to wait, and this is the one
   * number here anybody would want to change.
   */
  static override flags = {
    timeout: Flags.integer({
      description: 'Seconds to wait with nothing deploying before giving up',
      default: GIVE_UP_SECONDS,
    }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeployMonitor)

    const giveUpMs = flags.timeout * 1000
    const { ui, context } = await this.begin('Monitor Application Deployments', flags)

    // No `ensureRemoteGitRepo`, unlike `deploy`. Watching is passive: there is nothing here that
    // needs somewhere to push to, and offering to create a GitHub repository because you asked to
    // look at an application is a question nobody invited.
    const application = await resolveApplication(context, args.application)
    const environment = await resolveEnvironment(context, args.environment, { application })

    if (!this.isInteractive) {
      return this.watchHeadlessly(context, environment, giveUpMs)
    }

    await ui.deployMonitor({
      poll: (watching) => look(context, environment, watching),
      onOpen: () => {
        void openEnvironment(environment)
      },
      giveUpMs,
    })
  }

  /**
   * One line per status *change* rather than per poll, so a CI log gets a handful of lines instead
   * of one every three seconds. It watches a single deployment through to its end; a script that
   * wants the next one runs the command again.
   */
  protected async watchHeadlessly(
    context: ResolverContext,
    environment: Environment,
    giveUpMs: number,
  ): Promise<void> {
    let watching: string | null = null
    let announced = ''
    let giveUpAt = Date.now() + giveUpMs

    // A look before the clock is consulted, so `--timeout=0` still answers the question rather
    // than giving up without asking it.
    for (;;) {
      const deployment = await current(context, environment, watching)

      if (deployment === null) {
        watching = null
      } else {
        const label = deploymentMonitorLabel(deployment.status)

        watching = deployment.id
        giveUpAt = Date.now() + giveUpMs

        if (announced !== label) {
          announced = label

          this.emitJson({
            deployment_id: deployment.id,
            status: deployment.status,
            message: label,
            timestamp: Math.floor(Date.now() / 1000),
          })
        }

        if (deploymentIsFinished(deployment)) {
          const step = deploymentHasFailed(deployment)
            ? await fetchFailedStep(context, deployment.id)
            : null

          this.respond(
            {
              deployment_id: deployment.id,
              status: deployment.status,
              message: label,
              duration: duration(deploymentSeconds(deployment)),
              ...(deploymentHasFailed(deployment)
                ? {
                    failed_step: failedStepJson(step),
                  }
                : {}),
            },
            deploymentHasFailed(deployment) || deployment.status === 'cancelled' ? 1 : 0,
          )

          return
        }
      }

      if (Date.now() >= giveUpAt) {
        break
      }

      await sleep(STATUS_POLL_MS)
    }

    throw new CloudError('No active deployment found after waiting.')
  }
}

/**
 * What is happening to the environment right now.
 *
 * Once a deployment is being watched it is asked for by id; until then the environment's latest is
 * read, and a latest that has already finished counts as nothing happening. That is deliberate:
 * the monitor reports what it watched, so it never opens on a deployment from yesterday drawn as
 * though it had just landed.
 */
async function current(
  context: ResolverContext,
  environment: Environment,
  watching: string | null,
): Promise<Deployment | null> {
  if (watching === null) {
    const {
      items: [latest],
    } = await fetchDeployments(context, environment.id)

    return latest === undefined || deploymentIsFinished(latest) ? null : latest
  }

  const deployment = await fetchDeployment(context, watching)

  if (deployment === null || !deploymentIsFinished(deployment)) {
    return deployment
  }

  // The whole reason to watch from another window.
  await notify(
    `Deployment ${deploymentHasFailed(deployment) ? 'failed' : 'succeeded'}`,
    `${title(deployment)} · ${duration(deploymentSeconds(deployment))}`,
  )

  return deployment
}

/** The same answer, in the vocabulary the view draws. A null is nothing happening. */
async function look(
  context: ResolverContext,
  environment: Environment,
  watching: string | null,
): Promise<Poll> {
  const deployment = await current(context, environment, watching)

  if (deployment === null) {
    return { state: 'idle' }
  }

  if (!deploymentIsFinished(deployment)) {
    return { state: 'running', deployment: running(deployment) }
  }

  const step = deploymentHasFailed(deployment)
    ? await fetchFailedStep(context, deployment.id)
    : null

  return { state: 'finished', deployment: finished(deployment, step) }
}

/** The commit message is the handle; without one the hash is the only thing that tells two apart. */
const title = (deployment: Deployment): string =>
  deployment.commitMessage ?? deployment.commitHash ?? deployment.id

const running = (deployment: Deployment): RunningDeployment => ({
  id: deployment.id,
  title: title(deployment),
  author: deployment.commitAuthor,
  status: deploymentMonitorLabel(deployment.status),
  startedAt: deployment.startedAt,
})

const finished = (deployment: Deployment, step: FailedStep | null): FinishedDeployment => ({
  id: deployment.id,
  title: title(deployment),
  author: deployment.commitAuthor,
  duration: duration(deploymentSeconds(deployment)),
  failureReason: deployment.failureReason,
  // The box is kept on the timeline, so it names the command rather than holding the output: a
  // session that watched several failures would otherwise scroll each one's build log past.
  failedStep: deploymentHasFailed(deployment)
    ? `${step === null ? 'Full logs:' : `Failed at \`${step.description}\`. Full logs:`} \`${cloud()} deployment:logs ${deployment.id}\`.`
    : null,
  failed: deploymentHasFailed(deployment),
})

async function openEnvironment(environment: Environment): Promise<void> {
  const { openUrl } = await import('../../core/open.js')

  await openUrl(siteUrl(environment))
}
