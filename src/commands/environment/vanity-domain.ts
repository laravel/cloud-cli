import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'
import { writeWarningJson } from '@laravel/baton/core'
import { CloudApiError } from '../../api/errors.js'
import {
  awaitQueuedDeployment,
  QUEUED_MESSAGE,
  startDeployment,
  watchDeployment,
} from '../../core/deployments.js'
import { CloudError } from '../../core/errors.js'
import { deploymentHasFailed } from '../../models/deployment.js'
import { cloud } from '../../core/laravel-cli.js'

export default class EnvironmentVanityDomain extends CloudCommand {
  static override description =
    "Change an environment's Laravel Cloud domain (once every 30 minutes)"

  static override aliases = ['env:vanity-domain']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:vanity-domain production --name=my-store',
    'environment:vanity-domain production --name=my-store.laravel.cloud --deploy --force',
  )

  static override flags = {
    name: Flags.string({
      description: 'The part before the Laravel Cloud domain, such as my-store',
    }),
    deploy: Flags.boolean({
      description: 'Deploy the environment afterwards, so the new domain takes effect',
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentVanityDomain)
    const { ui, client, context } = await this.begin('Update Vanity Domain', flags)
    const form = this.form(ui, { flags, args })

    const environment = await resolveEnvironment(context, args.environment)
    const zone = zoneOf(environment)
    const current = labelOf(environment.vanityDomain, zone)

    const updated = await form.submit(async () => {
      const name = labelOf(
        await form.field<string>('name', {
          prompt: (previous) =>
            ui.text({
              label: 'Vanity domain',
              defaultValue: previous ?? current,
              ...(zone === '' ? {} : { suffix: `.${zone}` }),
              required: true,
              validate: (value) =>
                /^[A-Za-z0-9_-]{3,100}$/.test(labelOf(value, zone))
                  ? undefined
                  : 'Use 3 to 100 letters, numbers, dashes, or underscores.',
            }),
        }),
        zone,
      )

      if (name === current) {
        return null
      }

      if (flags.name !== undefined) {
        ui.change('Vanity domain', environment.vanityDomain || null, full(name, zone))
      }

      // The old address stops working, and Cloud allows one change every 30 minutes, so a mistake
      // cannot be put right straight away. That is why this confirms like a delete, not an update.
      if (flags.force !== true && environment.vanityDomain !== '') {
        ui.warning(
          `\`${environment.vanityDomain}\` stops working, and the domain can’t be changed again for 30 minutes.`,
        )
      }

      await this.confirmDestructive(ui, `Change the vanity domain to \`${full(name, zone)}\`?`)

      return ui.spin('Updating vanity domain...', async () => {
        await rateLimited(() =>
          client.PUT('/environments/{environment}/vanity-domain', {
            params: { path: { environment: environment.id } },
            body: { name },
          }),
        )

        return resolveEnvironment({ client, ui, interactive: false }, environment.id, {
          announce: false,
        })
      })
    })

    if (updated === null) {
      this.respond(environment)

      ui.warning(`\`${environment.name}\` already uses \`${environment.vanityDomain}\`.`)

      return
    }

    // Cloud serves the new domain only once the environment is deployed again.
    ui.success(`Environment \`${updated.name}\` will be at ${updated.url} after its next deploy.`)

    const deploy =
      flags.deploy === true ||
      (this.isInteractive && (await ui.confirm({ label: `Deploy \`${updated.name}\` now?` })))

    if (!deploy) {
      const message = `Deploy \`${updated.name}\` for the new domain to take effect, or pass \`--deploy\`.`

      if (this.jsonEnabled()) {
        writeWarningJson(message)
      } else if (!this.isInteractive) {
        ui.warning(message)
      }

      this.respond(updated)

      return
    }

    // Out before the deployment, so a script still learns the domain changed if the deploy fails.
    this.emitJson(updated)

    const start = await ui.spin('Starting deployment...', () => startDeployment(client, updated.id))

    if (start.queued) {
      ui.info(`${QUEUED_MESSAGE}.`)
    }

    const started = start.queued
      ? await awaitQueuedDeployment(ui, client, start.id)
      : start.deployment
    const finished = await watchDeployment(ui, client, started)

    if (deploymentHasFailed(finished)) {
      throw new CloudError(
        `Deployment failed: ${finished.failureReason ?? 'no reason given'}. See \`${cloud()} deployment:logs ${finished.id}\`.`,
      )
    }

    ui.success(`Deployed. \`${updated.name}\` is now at ${updated.url}`)
  }
}

/** Cloud allows one change every 30 minutes, and says how long is left in `Retry-After`. */
async function rateLimited<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof CloudApiError) || error.status !== 429) {
      throw error
    }

    const minutes = Math.ceil((error.retryAfter ?? 0) / 60)

    throw new CloudError(
      minutes > 0
        ? `The vanity domain was changed in the last 30 minutes. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
        : 'The vanity domain can only be changed once every 30 minutes.',
    )
  }
}

/** Everything after the first label: `store-production.laravel.cloud` is on `laravel.cloud`. */
const zoneOf = (environment: Environment): string =>
  environment.vanityDomain.split('.').slice(1).join('.')

/**
 * The API takes the first label and adds the zone itself, so a whole domain pasted in — which is
 * what anyone copying it from a browser has — is cut back to the part it wants.
 */
const labelOf = (name: string, zone: string): string =>
  zone !== '' && name.endsWith(`.${zone}`) ? name.slice(0, -(zone.length + 1)) : name

const full = (name: string, zone: string): string =>
  zone === '' ? name : `${labelOf(name, zone)}.${zone}`
