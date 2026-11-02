import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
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
    // the spinner, not after it.
    const deployment = await ui.spin('Starting environment...', async () => {
      const { data } = await client.POST('/environments/{environment}/start', {
        params: { path: { environment: environment.id } },
        body,
      })

      return data === undefined ? null : fetchDeployment(context, data.data.id)
    })

    if (deployment === null) {
      throw new CloudError(`Could not read the deployment that started \`${environment.name}\`.`)
    }

    this.respond(deployment)

    ui.success(`Environment \`${environment.name}\` started.`)
    ui.info(`Deployment \`${deployment.id}\` is running. Watch it with \`cloud deploy:monitor\`.`)
  }
}
