import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { awaitQueuedDeployment, QUEUED_MESSAGE } from '../../core/deployments.js'
import { fetchDeployment } from '../../core/resolve-deployment.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { DeploymentModel } from '../../models/deployment.js'
import { CloudError } from '../../core/errors.js'

export default class EnvironmentStart extends CloudCommand {
  static override description = 'Start a stopped environment, which deploys it'

  static override aliases = ['env:start']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:start staging',
    'environment:start staging --redeploy',
  )

  static override flags = {
    redeploy: Flags.boolean({
      description:
        'Deploy the commit of the latest deployment rather than the latest on the branch',
    }),
  }

  static override jsonModel = DeploymentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentStart)
    const { ui, client, context } = await this.begin('Start Environment', flags)

    const environment = await resolveEnvironment(context, args.environment)
    const body: RequestBody<'/environments/{environment}/start', 'post'> =
      flags.redeploy === true ? { redeploy: true } : {}

    // The response is the deployment without its environment, so it is fetched again whole — inside
    // the spinner, not after it. While the environment's resources are still provisioning, Cloud
    // answers 202 with a queued deployment instead, which has its own id and is not a deployment.
    const start = await ui.spin('Starting environment...', async () => {
      const { data } = await client.POST('/environments/{environment}/start', {
        params: { path: { environment: environment.id } },
        body,
      })

      if (data === undefined) {
        return null
      }

      // The vendored spec predates the 202, so its type names only a deployment.
      const type: string = data.data.type

      return type === 'queuedDeployments'
        ? { queued: true as const, id: data.data.id }
        : { queued: false as const, deployment: await fetchDeployment(context, data.data.id) }
    })

    if (start?.queued === true) {
      ui.info(`${QUEUED_MESSAGE}.`)
    }

    const deployment =
      start === null
        ? null
        : start.queued
          ? await awaitQueuedDeployment(ui, client, start.id)
          : start.deployment

    if (deployment === null) {
      throw new CloudError(`Could not read the deployment that started \`${environment.name}\`.`)
    }

    this.respond(deployment)

    ui.success(`Environment \`${environment.name}\` started.`)
    ui.info(`Deployment \`${deployment.id}\` is running. Watch it with \`cloud deploy:monitor\`.`)
  }
}
