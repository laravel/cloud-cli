import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'

export default class EnvironmentVanityDomain extends CloudCommand {
  static override description = "Change an environment's Laravel Cloud domain"

  static override aliases = ['env:vanity-domain']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:vanity-domain production --name=my-store',
    'environment:vanity-domain production --name=my-store.laravel.cloud --force',
  )

  static override flags = {
    name: Flags.string({
      description: 'The part before the Laravel Cloud domain, such as my-store',
    }),
    force: Flags.boolean({ description: 'Update without confirmation' }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentVanityDomain)
    const { ui, client, context } = await this.begin('Update Vanity Domain', flags)
    const form = this.form(ui, { flags, args })

    const environment = await resolveEnvironment(context, args.environment)
    const zone = zoneOf(environment)

    if (flags.name !== undefined) {
      this.reportChange(
        ui,
        'Vanity domain',
        environment.vanityDomain || null,
        full(flags.name, zone),
      )
    }

    // A flag-driven change confirms first, as every update here does, and this one more than most:
    // the old address stops working, and Cloud allows one change every 30 minutes, so a mistake
    // cannot be put right straight away.
    await this.confirmUpdate(ui, 'vanity domain', flags.name !== undefined)

    const updated = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Vanity domain',
            defaultValue: current ?? labelOf(environment.vanityDomain, zone),
            ...(zone === '' ? {} : { hint: `.${zone}` }),
            required: true,
          }),
      })

      return ui.spin('Updating vanity domain...', async () => {
        await client.PUT('/environments/{environment}/vanity-domain', {
          params: { path: { environment: environment.id } },
          body: { name: labelOf(name, zone) },
        })

        return resolveEnvironment({ client, ui, interactive: false }, environment.id, {
          announce: false,
        })
      })
    })

    this.emitJsonAndExit(updated)

    ui.success(`Vanity domain \`${updated.vanityDomain}\` updated.`)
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
