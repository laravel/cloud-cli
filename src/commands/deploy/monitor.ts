import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { duration } from '../../core/format.js'
import { notify } from '../../core/notify.js'
import { fetchAll, fetchDeployment } from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { resolveApplication } from '../../core/resolvers.js'
import type { ResolverContext } from '../../core/resolvers.js'
import {
  deploymentHasFailed,
  deploymentIsFinished,
  deploymentMonitorLabel,
  deploymentSeconds,
} from '../../models/deployment.js'
import type { Deployment, Environment } from '../../models/types.js'
import type { FinishedDeployment, Poll, RunningDeployment } from '../../ui/output.js'

/** How often the API is asked while a deployment is running. `deploy` polls at the same rate. */
const ACTIVE_MS = 3000

/** How long to sit with nothing happening before giving up, headless or not. */
const GIVE_UP_SECONDS = 300

export default class DeployMonitor extends CloudCommand {
  static override description = 'Monitor application deployments to Laravel Cloud'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name of the environment to monitor' }),
  }

  static override examples = [
    '<%= config.bin %> deploy:monitor',
    '<%= config.bin %> deploy:monitor my-app production',
    '<%= config.bin %> deploy:monitor --timeout=60',
  ]

  /**
   * Not in the PHP, which always waits five minutes. A watch that runs unattended wants to say how
   * long it is prepared to wait, and it is the one number here anybody would want to change.
   */
  static override flags = {
    timeout: Flags.integer({
      description: 'Seconds to wait with nothing deploying before giving up',
      default: GIVE_UP_SECONDS,
    }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeployMonitor)

    this.parsedFlags = flags

    const giveUpMs = flags.timeout * 1000

    const ui = await this.ui()

    ui.intro('Monitoring Application Deployments')

    await ui.slideIn('EYES ON THE *SKY*')

    const client = await this.client(ui)
    const context: ResolverContext = { client, ui, interactive: this.isInteractive }

    // No `ensureRemoteGitRepo`, unlike `deploy` and unlike the PHP's monitor. Watching is passive:
    // there is nothing here that needs somewhere to push to, and offering to create a GitHub
    // repository because you asked to look at an application is a question nobody invited.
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
      activeMs: ACTIVE_MS,
      giveUpMs,
    })
  }

  /**
   * One line per status *change* rather than per poll, so a CI log gets a handful of lines instead
   * of one every three seconds. It watches a single deployment through to its end, the way the
   * PHP does: a script that wants the next one runs the command again.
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
          this.emitJsonAndExit({
            deployment_id: deployment.id,
            status: deployment.status,
            message: label,
            duration: duration(deploymentSeconds(deployment)),
          })

          return
        }
      }

      if (Date.now() >= giveUpAt) {
        break
      }

      await sleep(ACTIVE_MS)
    }

    this.failAndExit('No active deployment found after waiting.')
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
    const [latest] = await fetchAll(context, environment.id)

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

  return deploymentIsFinished(deployment)
    ? { state: 'finished', deployment: finished(deployment) }
    : { state: 'running', deployment: running(deployment) }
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

const finished = (deployment: Deployment): FinishedDeployment => ({
  id: deployment.id,
  title: title(deployment),
  author: deployment.commitAuthor,
  duration: duration(deploymentSeconds(deployment)),
  failureReason: deployment.failureReason,
  failed: deploymentHasFailed(deployment),
})

async function openEnvironment(environment: Environment): Promise<void> {
  const { openUrl } = await import('../../core/open.js')

  await openUrl(environment.url)
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
