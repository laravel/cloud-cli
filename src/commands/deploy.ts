import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../api/client.js'
import { CloudCommand } from '../core/cloud-command.js'
import { applicationUrl } from '../models/application.js'
import { link } from '../ui/elements.js'
import { CloudError } from '../core/errors.js'
import { duration } from '../core/format.js'
import { updateCommands } from '../core/build-deploy-commands.js'
import { ensureRemoteGitRepo } from '../core/remote-repo.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import { findApplicationOrNull } from '../core/resolvers.js'
import {
  deploymentHasFailed,
  deploymentIsFinished,
  deploymentMonitorLabel,
  DeploymentModel,
  deploymentSeconds,
} from '../models/deployment.js'
import type { Deployment, Environment } from '../models/types.js'
import type { Ui } from '../ui/headless.js'

/**
 * How often the elapsed time is redrawn, and how often the status is re-read.
 *
 * The PHP loops every 900ms and calls the API every third pass, so both numbers fell out of one
 * `usleep` and neither was chosen. Split, they can each be the right size: the display is a clock
 * showing whole seconds, so it ticks once a second, and a deployment's status does not move faster
 * than a few seconds, so it is asked for every third tick. The view itself redraws at the
 * spinner's 80ms regardless — this is only how often the text it draws changes.
 */
const TICK = 1000
const POLL = TICK * 3

export default class Deploy extends CloudCommand {
  static override description = 'Deploy an application to Laravel Cloud'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name of the environment to deploy' }),
  }

  static override examples = [
    '<%= config.bin %> deploy',
    '<%= config.bin %> deploy my-app production --open',
    '<%= config.bin %> deploy --no-wait --json',
  ]

  static override flags = {
    open: Flags.boolean({
      description: 'Open the site in the browser after a successful deployment',
    }),
    'no-wait': Flags.boolean({ description: 'Initiate deployment and return immediately' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Deploy)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Deploying Application to Laravel Cloud')

    await ui.slideIn('TO THE *CLOUD*')

    const client = await this.client(ui)

    await ensureRemoteGitRepo(ui, this.isInteractive)

    const context = { client, ui, interactive: this.isInteractive }
    const application = await findApplicationOrNull(context, args.application)

    if (application === null) {
      return this.shipInstead(ui)
    }

    const environment = await resolveEnvironment(context, args.environment, { application })
    const started = await ui.spin('Starting deployment...', () => initiate(client, environment.id))

    // A status line as it happens, not only at the end: a deployment is the one command long
    // enough that a script wants to know where it is.
    this.emitJson({
      deployment_id: started.id,
      status: 'initiated',
      timestamp: Math.floor(Date.now() / 1000),
    })

    if (flags['no-wait'] === true) {
      this.emitJsonAndExit({ deployment_id: started.id, status: started.status })

      ui.success(`Deployment \`${started.id}\` started.`)

      return
    }

    const finished = await this.watch(ui, client, started)

    if (deploymentHasFailed(finished)) {
      return this.reportFailure(ui, client, application.id, environment, finished, flags)
    }

    this.emitJsonAndExit({
      status: finished.status,
      message: deploymentMonitorLabel(finished.status),
      timestamp: Math.floor(Date.now() / 1000),
      duration: duration(deploymentSeconds(finished)),
      url: environment.url,
    })

    // A box rather than a line: this is the last thing a deployment says and the URL is the part
    // anyone came for, so it gets a frame of its own instead of trailing off the end of a sentence.
    // The application and environment are not in it — the resolvers drew both a moment ago, and
    // nothing here spells out what is already on the screen.
    //
    // The history rather than this deployment: the dashboard's page for one is
    // `deployments/{slug}/{short commit hash}`, and `slug` — the deployment's ordinal within its
    // environment — is on no public resource and cannot be worked out from one. See API-NOTES.
    // The site's own URL is bare because it is the thing to copy; the dashboard link is labelled
    // because nobody wants to read that path.
    ui.callout(
      'Deployed',
      [
        `Finished in ${duration(deploymentSeconds(finished))}.`,
        link(environment.url),
        link(`${applicationUrl(application, environment.name)}/deployments`, 'Deployment history'),
      ],
      { type: 'success', info: finished.id },
    )

    if (flags.open === true) {
      const { openUrl } = await import('../core/open.js')

      await openUrl(environment.url)
    }
  }

  /**
   * Polls until the deployment stops moving, drawing the elapsed time and the status as it goes.
   *
   * Headless it emits a line per *status change* rather than per tick — the same events, without
   * a thousand identical lines in a CI log.
   */
  protected async watch(ui: Ui, client: CloudClient, started: Deployment): Promise<Deployment> {
    let latest = started
    let announced = ''

    await ui.task({ label: 'Deploying' }, async (log) => {
      let sincePoll = POLL
      let running = true

      while (running) {
        if (sincePoll >= POLL) {
          latest = await fetchDeployment(client, latest.id)
          sincePoll = 0
        }

        const label = deploymentMonitorLabel(latest.status)

        log.status(`${duration(deploymentSeconds(latest))} ${label}`)

        if (announced !== label) {
          announced = label

          this.emitJson({
            status: latest.status,
            message: label,
            timestamp: Math.floor(Date.now() / 1000),
          })
        }

        running = !deploymentIsFinished(latest)

        if (running) {
          await sleep(TICK)
          sincePoll += TICK
        }
      }
    })

    return latest
  }

  /**
   * A failed deployment is almost always the build or deploy command, so the offer to fix them and
   * try again is here rather than a line telling you which other command to go and run.
   */
  protected async reportFailure(
    ui: Ui,
    client: CloudClient,
    applicationId: string,
    environment: Environment,
    deployment: Deployment,
    flags: { open?: boolean },
  ): Promise<void> {
    this.emitJson({
      deployment_id: deployment.id,
      status: 'failed',
      failure_reason: deployment.failureReason,
      hint: 'Check the build and deploy commands with environment:get, and change them with environment:update',
    })

    if (!this.isInteractive) {
      this.failAndExit(`Deployment failed: ${deployment.failureReason ?? 'no reason given'}`)
    }

    ui.error(`Deployment failed: ${deployment.failureReason ?? 'no reason given'}`)

    if (await ui.confirm({ label: 'Edit the build and deploy commands and try again?' })) {
      await updateCommands(client, ui, environment)

      if (await ui.confirm({ label: 'Re-deploy?' })) {
        await this.runSubcommand('deploy', [
          applicationId,
          environment.name,
          ...(flags.open === true ? ['--open'] : []),
        ])

        return
      }
    }

    this.exit(1)
  }

  /**
   * Nothing to deploy to yet, which is what `ship` is for.
   *
   * **Headless it says so and stops.** The PHP runs `ship` here, which creates an application and,
   * on its opinionated path, a database cluster — so a `deploy` in a CI job against a repository
   * Cloud does not know would quietly provision billable infrastructure. Deploying and creating an
   * application are different decisions and only one of them was asked for. The `redirect` line is
   * still emitted, so a script that does want the hand-off can take it itself.
   *
   * Interactively the question can simply be asked, so it is.
   */
  protected async shipInstead(ui: Ui): Promise<void> {
    if (!this.isInteractive) {
      this.emitJson({
        status: 'redirect',
        message: 'No application found for this repository. Run `cloud ship` to create one.',
        command: 'ship',
      })

      this.failAndExit('No application found for this repository. Run `cloud ship` to create one.')
    }

    ui.warning('No Laravel Cloud application exists for this repository.')

    if (!(await ui.confirm({ label: 'Ship this application to Laravel Cloud?' }))) {
      this.failAndExit('Cancelled')
    }

    await this.runSubcommand('ship', [])
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

async function initiate(client: CloudClient, environmentId: string): Promise<Deployment> {
  const { data } = await client.POST('/environments/{environment}/deployments', {
    params: { path: { environment: environmentId } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the deployment it started.')
  }

  return DeploymentModel.fromResource(data.data, data.included)
}

async function fetchDeployment(client: CloudClient, id: string): Promise<Deployment> {
  const { data } = await client.GET('/deployments/{deployment}', {
    params: { path: { deployment: id }, query: { include: ['environment', 'initiator'] } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the deployment.')
  }

  return DeploymentModel.fromResource(data.data, data.included)
}
