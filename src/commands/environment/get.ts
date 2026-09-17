import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { resolveApplication } from '../../core/resolvers.js'
import { applicationUrl } from '../../models/application.js'
import { EnvironmentModel, statusLabel } from '../../models/environment.js'
import type { DataListEntry } from '../../ui/components/DataList.js'
import type { Environment } from '../../models/types.js'
import { maskEnvironmentVariables } from '../../core/sensitive.js'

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

    this.emitJsonAndExit(environment)

    // Re-fetched whole for the dashboard URL: what the environment carries is a summary, and the
    // URL needs the organization slug.
    const application = await resolveApplication(
      context,
      environment.application?.id ?? undefined,
      { announce: false },
    )

    ui.dataList(this.describe(environment, application, flags['show-sensitive'] === true))
  }

  protected describe(
    environment: Environment,
    application: Parameters<typeof applicationUrl>[0],
    reveal: boolean,
  ): DataListEntry[] {
    return [
      ['Name', environment.name],
      ['ID', environment.id],
      ['Branch', environment.branch],
      ['Status', statusLabel(environment)],
      ['Web URL', environment.url],
      ['Dashboard URL', applicationUrl(application, environment.name)],
      ['PHP Version', environment.phpMajorVersion],
      ['Node Version', environment.nodeVersion],
      // `deploy`'s failure hint sends you here to check these two, and they were not on the list.
      ['Build Command', environment.buildCommand],
      ['Deploy Command', environment.deployCommand],
      ['Instances', String((environment.instances ?? []).length)],
      // `environment:variables` can add, change and delete them; nothing could show them.
      ['Environment Variables', variableLines(environment, reveal)],
    ]
  }
}

/** `KEY  value` lines, masked by default — the only place the variables can be read. */
const variableLines = (environment: Environment, reveal: boolean): string[] =>
  maskEnvironmentVariables(environment.environmentVariables, reveal).map(
    (variable) => `${variable.key}  ${variable.value}`,
  )
