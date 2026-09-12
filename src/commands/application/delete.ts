import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { findApplication } from '../../core/resolvers.js'
import type { Application } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

export default class ApplicationDelete extends CloudCommand {
  static override description = 'Delete an application'

  static override aliases = ['app:delete']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> application:delete my-app',
    '<%= config.bin %> application:delete my-app --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Deleting Application')

    const application = await this.resolveApplication(ui, args.application)

    ui.answered('Application', application.name, application.id)

    await this.confirmDestructive(ui, `Delete application '${application.name}'?`)

    await ui.spin('Deleting application...', () => this.deleteApplication(application.id))

    this.emitJsonAndExit('Application deleted.')

    ui.success('Application deleted.')
    ui.outro()
  }

  protected async resolveApplication(ui: Ui, identifier: string | undefined): Promise<Application> {
    if (identifier !== undefined) {
      return ui.spin('Fetching application...', () => findApplication(this.client(), identifier))
    }

    if (!this.isInteractive) {
      this.failAndExit('An application ID or name is required. Provide it as an argument.')
    }

    const applications = await ui.spin('Fetching applications...', () => this.fetchApplications())

    const chosen = await ui.select({
      label: 'Application',
      options: applications.map((application) => ({
        value: application.id,
        label: application.name,
      })),
      searchable: true,
    })

    return findApplication(this.client(), chosen)
  }

  protected async fetchApplications(): Promise<Application[]> {
    const { ApplicationModel } = await import('../../models/application.js')
    const { data } = await this.client().GET('/applications')

    return (data?.data ?? []).map((resource) => ApplicationModel.fromResource(resource))
  }

  protected async deleteApplication(id: string): Promise<void> {
    await this.client().DELETE('/applications/{application}', {
      params: { path: { application: id } },
    })
  }
}
