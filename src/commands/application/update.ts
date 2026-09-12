import { Args, Flags } from '@oclif/core'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { findApplication } from '../../core/resolvers.js'
import { ApplicationModel } from '../../models/application.js'
import type { Application } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type UpdateBody = components['schemas']['UpdateApplicationRequest']

/** Everything this command can change, in the order it offers them. */
type Field = {
  key: keyof UpdateBody
  label: string
  /** Defaults to the key with underscores as dashes, as the form does. */
  flag?: string
  was: (application: Application) => string | null
  ask: (ui: Ui, application: Application, current: string | undefined) => Promise<string>
}

const NAME_PATTERN = /^[\p{Script=Latin}0-9 _.'-]+$/u

const FIELDS: readonly Field[] = [
  {
    key: 'name',
    label: 'Name',
    was: (application) => application.name,
    ask: (ui, application, current) =>
      ui.text({
        label: 'Name',
        defaultValue: current ?? application.name,
        required: true,
        validate: (value) => {
          if (value.length < 3 || value.length > 40) {
            return 'Name must be 3 to 40 characters.'
          }

          return NAME_PATTERN.test(value)
            ? undefined
            : "Name must contain only letters, numbers, spaces, and: _ . ' -"
        },
      }),
  },
  {
    key: 'slug',
    label: 'Slug',
    was: (application) => application.slug,
    ask: (ui, application, current) =>
      ui.text({
        label: 'Slug',
        defaultValue: current ?? application.slug,
        required: true,
        validate: (value) => (value.length < 3 ? 'Slug must be at least 3 characters.' : undefined),
      }),
  },
  {
    key: 'repository',
    label: 'Repository',
    was: (application) => application.repositoryFullName,
    ask: (ui, application, current) =>
      ui.text({
        label: 'Repository',
        defaultValue: current ?? application.repositoryFullName ?? '',
        required: true,
      }),
  },
  {
    key: 'slack_channel',
    label: 'Slack channel',
    was: (application) => application.slackChannel,
    ask: (ui, application, current) =>
      ui.text({
        label: 'Slack channel',
        defaultValue: current ?? application.slackChannel ?? '',
      }),
  },
  {
    key: 'default_environment_id',
    label: 'Default environment',
    flag: 'default-environment',
    was: (application) => application.defaultEnvironmentId,
    ask: (ui, application, current) =>
      ui.select({
        label: 'Default environment',
        options: application.environments.map((environment) => ({
          value: environment.id,
          label: environment.name,
        })),
        defaultValue: current ?? application.defaultEnvironmentId ?? '',
      }),
  },
]

export default class ApplicationUpdate extends CloudCommand {
  static override description = 'Update an application'

  static override aliases = ['app:update']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> application:update my-app --name="New name"',
    '<%= config.bin %> application:update my-app --default-environment=production',
  ]

  static override flags = {
    name: Flags.string({ description: 'Application name' }),
    slug: Flags.string({ description: 'Application slug' }),
    repository: Flags.string({ description: 'Repository (owner/repo format)' }),
    'slack-channel': Flags.string({ description: 'Slack channel for notifications' }),
    'default-environment': Flags.string({ description: 'Default environment ID or name' }),
  }

  static override jsonModel = ApplicationModel

  static readonly includes = ['organization', 'environments', 'defaultEnvironment'] as const

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()
    const form = this.form(ui, { flags, args })

    ui.intro('Updating Application')

    const application = await this.resolveApplication(ui, args.application)
    const changing = await this.fieldsToChange(ui, flags)

    const updated = await form.submit(async () => {
      const body: Record<string, string> = {}

      for (const field of changing) {
        body[field.key] = await form.field(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) => field.ask(ui, application, current),
        })
      }

      for (const field of changing) {
        ui.dataList([[field.label, `${field.was(application) ?? '—'} → ${body[field.key] ?? ''}`]])
      }

      return ui.spin('Updating application...', () => this.update(application.id, body))
    })

    this.emitJsonAndExit(updated)

    ui.success(`https://cloud.laravel.com/applications/${updated.id}`)
    ui.outro()
  }

  /** The flags decide, and when none were passed there is a list to pick from. */
  protected async fieldsToChange(ui: Ui, flags: Record<string, unknown>): Promise<Field[]> {
    const passed = FIELDS.filter((field) => flags[field.flag ?? field.key.replaceAll('_', '-')])

    if (passed.length > 0) {
      return passed
    }

    if (!this.isInteractive) {
      this.failAndExit('No fields to update. Provide at least one option.')
    }

    const chosen = await ui.multiselect({
      label: 'What do you want to update?',
      options: FIELDS.map((field) => ({ value: field.key, label: field.label })),
      required: 'Select at least one field to update.',
    })

    return FIELDS.filter((field) => chosen.includes(field.key))
  }

  protected async resolveApplication(ui: Ui, identifier: string | undefined): Promise<Application> {
    if (identifier !== undefined) {
      return ui.spin('Fetching application...', () => this.fetchApplication(identifier))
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

    return this.fetchApplication(chosen)
  }

  protected fetchApplication(identifier: string): Promise<Application> {
    return findApplication(this.client(), identifier, ApplicationUpdate.includes)
  }

  protected async fetchApplications(): Promise<Application[]> {
    const { data } = await this.client().GET('/applications')

    return (data?.data ?? []).map((resource) => ApplicationModel.fromResource(resource))
  }

  protected async update(id: string, body: Record<string, string>): Promise<Application> {
    await this.client().PATCH('/applications/{application}', {
      params: { path: { application: id } },
      body: body as UpdateBody,
    })

    return this.fetchApplication(id)
  }
}
