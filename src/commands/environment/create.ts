import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveApplication } from '../../core/resolvers.js'
import { applicationUrl } from '../../models/application.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'

export default class EnvironmentCreate extends CloudCommand {
  static override description = 'Create a new environment'

  static override aliases = ['env:create']

  static override args = {
    application: Args.string({ description: 'The application ID' }),
  }

  static override examples = [
    '<%= config.bin %> environment:create',
    '<%= config.bin %> environment:create my-app --name=staging --branch=develop',
  ]

  static override flags = {
    name: Flags.string({ description: 'Environment name' }),
    branch: Flags.string({ description: 'Git branch' }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Creating Environment')

    const client = await this.client(ui)

    const form = this.form(ui, { flags, args })

    const application = await resolveApplication(
      { client, ui, interactive: this.isInteractive },
      args.application,
    )

    const environment = await form.submit(async () => {
      const branch = await this.currentBranch()

      const name = await form.field('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? branch, required: true }),
        fallback: () => (branch === '' ? undefined : branch),
      })

      const onBranch = await form.field('branch', {
        prompt: (current) =>
          ui.text({ label: 'Branch', defaultValue: current ?? branch, required: true }),
        fallback: () => (branch === '' ? undefined : branch),
      })

      return ui.spin('Creating environment...', () =>
        this.createEnvironment(client, application.id, name, onBranch),
      )
    })

    this.emitJsonAndExit(environment)

    ui.dataList([
      ['Dashboard URL', applicationUrl(application, environment.name)],
      ['Web URL', environment.url],
    ])
  }

  /** Lazily imported: it shells out through execa, which a JSON run should not pay to load. */
  protected async currentBranch(): Promise<string> {
    const { currentBranch } = await import('../../core/git.js')

    return (await currentBranch().catch(() => null)) ?? ''
  }

  protected async createEnvironment(
    client: CloudClient,
    applicationId: string,
    name: string,
    branch: string,
  ): Promise<Environment> {
    const { data } = await client.POST('/applications/{application}/environments', {
      params: { path: { application: applicationId } },
      body: { name, branch },
    })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created environment.')
    }

    return EnvironmentModel.fromResource(data.data, data.included)
  }
}
