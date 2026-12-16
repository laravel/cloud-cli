import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../api/client.js'
import { updateCommands } from '../core/build-deploy-commands.js'
import { CloudCommand } from '../core/cloud-command.js'
import { CloudError } from '../core/errors.js'
import { cli } from '@laravel/baton/oclif'
import { customVariables, localVariables, notOnCloud } from '../core/env-file.js'
import { duration } from '../core/format.js'
import { detectProject, projectRoot } from '../core/project.js'
import {
  awaitQueuedDeployment,
  QUEUED_MESSAGE,
  startDeployment,
  watchDeployment,
} from '../core/deployments.js'
import { ensureRemoteGitRepo } from '../core/remote-repo.js'
import { fetchFailedStep, outputTail, TAIL_LINES } from '../core/resolve-deployment.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import { findApplicationOrNull } from '../core/resolvers.js'
import { applicationUrl } from '../models/application.js'
import { failedStepJson, stepTitle } from '../models/deployment-logs.js'
import { siteUrl } from '../models/environment.js'
import {
  deploymentHasFailed,
  deploymentMonitorLabel,
  deploymentSeconds,
} from '../models/deployment.js'
import type { Application, Deployment, Environment } from '../models/types.js'
import { link } from '@laravel/baton/callout'
import type { Ui } from '../ui/headless.js'
import { cloud } from '../core/laravel-cli.js'

/** What a failed deployment offers next. Named once, so an option and its branch cannot drift. */
const NEXT = { edit: 'edit', logs: 'logs', cancel: 'cancel' } as const

export default class Deploy extends CloudCommand {
  static override description = 'Deploy an application to Laravel Cloud'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name of the environment to deploy' }),
  }

  static override examples = cli(
    'deploy',
    'deploy my-app production --open',
    'deploy --no-wait --json',
    'deploy --push-env',
    'deploy my-app production --push-env-keys=SLACK_BOT_TOKEN,STRIPE_KEY -n',
  )

  static override flags = {
    open: Flags.boolean({
      description: 'Open the site in the browser after a successful deployment',
    }),
    'no-wait': Flags.boolean({ description: 'Initiate deployment and return immediately' }),
    'push-env': Flags.boolean({
      description: 'Choose variables from the local .env to set before deploying',
    }),
    'push-env-keys': Flags.string({
      description: 'Comma-separated keys from the local .env to set before deploying',
    }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Deploy)
    const { ui, client, context } = await this.begin('Deploy Application to Laravel Cloud', flags)

    const pushKeys = (flags['push-env-keys'] ?? '')
      .split(',')
      .map((key) => key.trim())
      .filter((key) => key !== '')
    const pushing = flags['push-env'] === true || flags['push-env-keys'] !== undefined

    if (pushing && pushKeys.length === 0 && !this.isInteractive) {
      throw new CloudError(
        'Name the variables to set with `--push-env-keys`, e.g. `--push-env-keys=KEY_ONE,KEY_TWO`.',
        { code: 'invalid_usage' },
      )
    }

    // A named application needs no checkout; only working one out from the remote does.
    if (args.application === undefined) {
      await ensureRemoteGitRepo(ui, this.isInteractive)
    }

    const application = await findApplicationOrNull(context, args.application)

    if (application === null) {
      return this.shipInstead(ui)
    }

    const environment = await resolveEnvironment(context, args.environment, { application })

    if (pushing) {
      await this.pushVariables(ui, client, application, environment, pushKeys)
    }

    const start = await ui.spin('Starting deployment...', () =>
      startDeployment(client, environment.id),
    )

    if (start.queued) {
      const queued = { queued_deployment_id: start.id, status: 'queued', message: QUEUED_MESSAGE }

      this.emitJson({ ...queued, timestamp: Math.floor(Date.now() / 1000) })

      if (flags['no-wait'] === true) {
        this.respond(queued)

        ui.success(`Deployment \`${start.id}\` queued.`)

        return
      }

      ui.info(`${QUEUED_MESSAGE}.`)
    }

    const started = start.queued
      ? await awaitQueuedDeployment(ui, client, start.id)
      : start.deployment

    // A status line as it happens, not only at the end: a deployment is the one command long
    // enough that a script wants to know where it is.
    this.emitJson({
      deployment_id: started.id,
      status: 'initiated',
      timestamp: Math.floor(Date.now() / 1000),
    })

    if (flags['no-wait'] === true) {
      this.respond({ deployment_id: started.id, status: started.status })

      ui.success(`Deployment \`${started.id}\` started.`)

      return
    }

    const finished = await watchDeployment(ui, client, started, (latest, label) =>
      this.emitJson({
        status: latest.status,
        message: label,
        timestamp: Math.floor(Date.now() / 1000),
      }),
    )

    if (deploymentHasFailed(finished)) {
      return this.reportFailure(ui, client, application.id, environment, finished, flags)
    }

    if (finished.status === 'cancelled') {
      this.respond(
        {
          deployment_id: finished.id,
          status: finished.status,
          message: deploymentMonitorLabel(finished.status),
          timestamp: Math.floor(Date.now() / 1000),
        },
        1,
      )

      throw new CloudError(`Deployment \`${finished.id}\` was cancelled.`)
    }

    this.respond({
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
    // environment — is on no public resource and cannot be worked out from one.
    // The site's own URL is bare because it is the thing to copy; the dashboard link is labeled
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

      await openUrl(siteUrl(environment))
    }
  }

  /**
   * Sets variables from the local environment file before the deployment that will read them.
   *
   * A key named outright goes up whatever it is, a stock one included. The picker offers only what
   * `ship` would, and of that only what is new or different on Cloud, so the list is the handful a
   * package's install step just wrote rather than the whole file.
   */
  protected async pushVariables(
    ui: Ui,
    client: CloudClient,
    application: Application,
    environment: Environment,
    named: string[],
  ): Promise<void> {
    const root = await projectRoot(application.rootDirectory)
    const project = await detectProject(root)

    let local: Map<string, string>
    let keys: readonly string[]

    if (named.length > 0) {
      local = await localVariables(root, project)

      const missing = named.filter((key) => !local.has(key))

      if (missing.length > 0) {
        throw new CloudError(
          `Not in the local environment file: ${missing.map((key) => `\`${key}\``).join(', ')}`,
          { code: 'validation_failed' },
        )
      }

      keys = named
    } else {
      local = await customVariables(root, project)

      const changed = notOnCloud(local, environment.environmentVariables)

      if (changed.length === 0) {
        ui.info('No new or changed variables in the local environment file.')

        return
      }

      keys = await ui.multiselect({
        label: `Which local variables should be set on \`${environment.name}\`?`,
        options: changed.map((key) => ({ value: key, label: key })),
        hint: 'New or changed compared to Cloud.',
      })
    }

    if (keys.length === 0) {
      return
    }

    await ui.spin('Setting environment variables...', () =>
      client.POST('/environments/{environment}/variables', {
        params: { path: { environment: environment.id } },
        body: {
          method: 'set',
          variables: keys.map((key) => ({ key, value: local.get(key) ?? '' })),
        },
      }),
    )

    ui.success(
      `Environment variables ${keys.map((key) => `\`${key}\``).join(', ')} set on \`${environment.name}\`.`,
    )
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
    // Before the fetch, so the spinner reads as fetching the details of a failure already named.
    // A no-op on a JSON run, where the failure goes to stderr through the error thrown below.
    ui.error(`Deployment failed: ${deployment.failureReason ?? 'no reason given'}`)

    const step = await ui.spin('Fetching deployment logs...', () =>
      fetchFailedStep({ client, ui, interactive: this.isInteractive }, deployment.id),
    )

    this.emitJson({
      deployment_id: deployment.id,
      status: 'failed',
      failure_reason: deployment.failureReason,
      // The whole output, not a tail: a CI log is read after the fact, with nothing to go and ask.
      failed_step: failedStepJson(step),
      hint: 'Check the build and deploy commands with environment:get, and change them with environment:update',
    })

    if (!this.isInteractive) {
      throw new CloudError(`Deployment failed: ${deployment.failureReason ?? 'no reason given'}`)
    }

    if (step !== null && step.output !== null && step.output.trim() !== '') {
      const { text, cut } = outputTail(step.output)

      ui.codeBlock(text, 'output', {
        title: stepTitle(step.phase, step.description),
        state: 'failure',
        fit: true,
        ...(cut ? { footer: `Last ${TAIL_LINES} lines` } : {}),
      })
    }

    const nextStep = await ui.select({
      label: 'What do you want to do?',
      options: [
        { label: 'Edit build and deploy commands and try again', value: NEXT.edit },
        { label: 'View full logs', value: NEXT.logs },
        { label: 'Cancel', value: NEXT.cancel },
      ],
    })

    if (nextStep === NEXT.cancel) {
      this.exit(1)
    }

    // Reading the logs is how someone finds out what to change, so the offer to change it follows.
    if (nextStep === NEXT.logs) {
      await this.runSubcommand('deployment:logs', [deployment.id])

      if (!(await ui.confirm({ label: 'Edit build and deploy commands and try again?' }))) {
        this.exit(1)
      }
    }

    await updateCommands(client, ui, environment)

    if (await ui.confirm({ label: 'Re-deploy?' })) {
      await this.runSubcommand('deploy', [
        applicationId,
        environment.name,
        ...(flags.open === true ? ['--open'] : []),
      ])

      return
    }

    this.exit(1)
  }

  /**
   * Nothing to deploy to yet, which is what `ship` is for.
   *
   * **Headless it says so and stops.** Handing off to `ship` would create an application and a
   * database cluster, so a `deploy` in a CI job against a repository Cloud does not know would
   * quietly provision billable infrastructure. Deploying and creating an application are different
   * decisions and only one of them was asked for. The `redirect` line is still emitted, so a script
   * that does want the hand-off can take it itself.
   *
   * Interactively the question can simply be asked, so it is.
   */
  protected async shipInstead(ui: Ui): Promise<void> {
    if (!this.isInteractive) {
      this.emitJson({
        status: 'redirect',
        message: `No application found for this repository. Run \`${cloud()} ship\` to create one.`,
        command: 'ship',
      })

      throw new CloudError(
        `No application found for this repository. Run \`${cloud()} ship\` to create one.`,
      )
    }

    ui.warning('No Laravel Cloud application exists for this repository.')

    if (!(await ui.confirm({ label: 'Ship this application to Laravel Cloud?' }))) {
      throw new CloudError('Canceled.')
    }

    await this.runSubcommand('ship', [])
  }
}
