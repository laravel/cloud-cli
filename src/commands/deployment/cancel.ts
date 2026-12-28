import { Args, Flags } from '@oclif/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand } from '../../core/cloud-command.js'
import { ID_PREFIX } from '../../core/id-prefixes.js'
import { resolveDeployment } from '../../core/resolve-deployment.js'

export default class DeploymentCancel extends CloudCommand {
  static override description = 'Cancel a deployment that is queued, pending or building'

  static override args = {
    deployment: Args.string({ description: 'The deployment ID or queued deployment ID' }),
  }

  static override examples = cli(
    'deployment:cancel',
    'deployment:cancel depl-9f02f903-… --force',
    'deployment:cancel qdepl-9f02f903-… --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DeploymentCancel)
    const { ui, client, context } = await this.begin('Cancel Deployment', flags)

    // `deploy --no-wait` hands back either kind of id.
    if (args.deployment?.startsWith(ID_PREFIX.queuedDeployment) === true) {
      const id = args.deployment

      await this.confirmDestructive(ui, `Cancel queued deployment \`${id}\`?`)

      await ui.spin('Canceling queued deployment...', () =>
        client.POST('/queued-deployments/{queuedDeployment}/cancel', {
          params: { path: { queuedDeployment: id } },
        }),
      )

      this.respond({ queued_deployment_id: id, status: 'cancelled' })

      ui.success(`Queued deployment \`${id}\` canceled.`)

      return
    }

    const deployment = await resolveDeployment(context, args.deployment)

    await this.confirmDestructive(ui, `Cancel deployment \`${deployment.id}\`?`)

    await ui.spin('Canceling deployment...', () =>
      client.POST('/deployments/{deployment}/cancel', {
        params: { path: { deployment: deployment.id } },
      }),
    )

    this.respond({ deployment_id: deployment.id, status: 'cancelled' })

    ui.success(`Deployment \`${deployment.id}\` canceled.`)
  }
}
