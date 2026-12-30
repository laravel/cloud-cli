import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { resolveApplication } from '../../core/resolvers.js'
import { applicationUrl } from '../../models/application.js'
import {
  buildAddonList,
  EnvironmentModel,
  runsPhp,
  sender,
  statusLabel,
} from '../../models/environment.js'
import type { DetailEntry } from '@laravel/baton/components'
import type { Environment } from '../../models/types.js'
import { maskEnvironmentVariables } from '../../models/environment.js'

export default class EnvironmentGet extends CloudCommand {
  static override description = 'Get environment details'

  static override aliases = ['env:get']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:get',
    'environment:get production --json --fields=id,name,url',
  )

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentGet)
    const { ui, context } = await this.begin('Environment Details', flags)

    const environment = await resolveEnvironment(context, args.environment, { announce: false })

    this.respond(environment)

    // Re-fetched whole for the dashboard URL: what the environment carries is a summary, and the
    // URL needs the organization slug.
    const application = await resolveApplication(
      context,
      environment.application?.id ?? undefined,
      { announce: false },
    )

    ui.details(this.describe(environment, application, flags['show-sensitive'] === true))
  }

  protected describe(
    environment: Environment,
    application: Parameters<typeof applicationUrl>[0],
    reveal: boolean,
  ): DetailEntry[] {
    return [
      { label: 'Name', value: environment.name },
      { label: 'ID', value: environment.id },
      { label: 'Branch', value: environment.branch },
      { label: 'Status', value: statusLabel(environment) },
      { label: 'Color', value: environment.color },
      { label: 'Web URL', value: environment.url },
      { label: 'Dashboard URL', value: applicationUrl(application, environment.name) },
      ...(runsPhp(environment)
        ? [{ label: 'PHP Version', value: environment.phpMajorVersion }]
        : []),
      { label: 'Node Version', value: environment.nodeVersion },
      // `deploy`'s failure hint sends you here to check these two, and they were not on the list.
      { label: 'Build Command', value: environment.buildCommand },
      { label: 'Deploy Command', value: environment.deployCommand },
      {
        label: 'Build Add-ons',
        value: environment.buildAddons.length === 0 ? null : buildAddonList(environment),
      },
      { label: 'Instances', value: String((environment.instances ?? []).length) },
      { label: 'Resend', value: environment.resend === null ? null : sender(environment.resend) },
      // `environment:variables` can add, change and delete them; nothing could show them.
      { label: 'Environment Variables', value: variableLines(environment, reveal) },
    ]
  }
}

/** `KEY  value` lines, masked by default — the only place the variables can be read. */
const variableLines = (environment: Environment, reveal: boolean): string[] =>
  maskEnvironmentVariables(environment.environmentVariables, reveal).map(
    (variable) => `${variable.key}  ${variable.value}`,
  )
