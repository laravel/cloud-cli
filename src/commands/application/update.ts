import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveApplication } from '../../core/resolvers.js'
import { SOURCE_PROVIDER_LABELS, SOURCE_PROVIDERS } from '../../core/source-providers.js'
import { ApplicationModel, applicationUrl } from '../../models/application.js'
import type { Application } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type UpdateBody = components['schemas']['UpdateApplicationRequest']

/** Everything this command can change, in the order it offers them. */
type Field = {
  key: keyof UpdateBody | 'avatar'
  label: string
  /** Defaults to the key with underscores as dashes, as the form does. */
  flag?: string
  was: (application: Application) => string | null
  ask: (ui: Ui, application: Application, current: string | undefined) => Promise<string>
  /** Writes the answer into the request; `body[field.key]` cannot be typed through a union key. */
  write?: (body: UpdateBody, value: string) => void
  /** Checked after the value resolves, so a flag and a prompt are held to the same rule. */
  check?: (value: string) => string | undefined
}

const NAME_PATTERN = /^[\p{Script=Latin}0-9 _.'-]+$/u

const FIELDS: readonly Field[] = [
  {
    key: 'name',
    write: (body, value) => {
      body.name = value
    },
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
    write: (body, value) => {
      body.slug = value
    },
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
    write: (body, value) => {
      body.repository = value
    },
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
    key: 'source_control_provider_type',
    // The guard is unreachable — `check` below has already refused anything else — but it is what
    // narrows the string to the enum without a cast.
    write: (body, value) => {
      const provider = oneOf(Object.values(SOURCE_PROVIDERS), value)

      if (provider !== undefined) {
        body.source_control_provider_type = provider
      }
    },
    label: 'Source provider',
    flag: 'source-provider',
    check: (value) =>
      oneOf(Object.values(SOURCE_PROVIDERS), value) === undefined
        ? `Unknown source provider [${value}]. Use one of: ${Object.values(SOURCE_PROVIDERS).join(', ')}`
        : undefined,
    // Never reported as a change: the API does not tell us which provider the repository is on.
    was: () => null,
    ask: (ui, _application, current) =>
      ui.select({
        label: 'Source provider',
        options: Object.entries(SOURCE_PROVIDER_LABELS).map(([value, label]) => ({ value, label })),
        defaultValue: current ?? SOURCE_PROVIDERS.github,
      }),
  },
  {
    key: 'avatar',
    label: 'Avatar',
    was: () => null,
    // Lazily imported: reading the repository for icons costs a git call no other field pays for.
    ask: async (ui) => (await import('../../core/avatars.js')).selectAvatar(ui),
  },
  {
    key: 'default_environment_id',
    write: (body, value) => {
      body.default_environment_id = value
    },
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
  {
    key: 'slack_channel',
    write: (body, value) => {
      body.slack_channel = value
    },
    label: 'Slack channel',
    was: (application) => application.slackChannel,
    ask: (ui, application, current) =>
      ui.text({
        label: 'Slack channel',
        defaultValue: current ?? application.slackChannel ?? '',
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
    'source-provider': Flags.string({
      description: 'Source provider (github, gitlab, gitlab_self_hosted, bitbucket)',
    }),
    avatar: Flags.string({ description: 'Avatar URL or full path to a file' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = ApplicationModel

  static readonly includes = ['organization', 'environments', 'defaultEnvironment'] as const

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating Application')

    const client = await this.client(ui)
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const application = await resolveApplication(
      { client, ui, interactive: this.isInteractive },
      args.application,
    )
    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag ?? field.key.replaceAll('_', '-')]

      if (typeof passed === 'string') {
        this.reportChange(ui, field.label, field.was(application), passed)
      }
    }

    await this.confirmUpdate(ui, 'application', fromFlags)

    const updated = await form.submit(async () => {
      const body: UpdateBody = {}
      let avatar = ''

      for (const field of changing) {
        const value = await form.field<string>(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) => field.ask(ui, application, current),
        })
        const problem = field.check?.(value)

        if (problem !== undefined) {
          this.failAndExit(problem)
        }

        if (field.key === 'avatar') {
          avatar = value
        }

        field.write?.(body, value)
      }

      const result = await ui.spin('Updating application...', () =>
        this.update(ui, client, application.id, body),
      )

      // A second request, and only when there is an avatar to send — as in the PHP.
      if (avatar !== '') {
        await ui.spin('Updating application avatar...', () =>
          this.uploadAvatar(client, application.id, avatar),
        )
      }

      return result
    })

    this.emitJsonAndExit(updated)

    ui.success(applicationUrl(updated))
    ui.outro()
  }

  protected async update(
    ui: Ui,
    client: CloudClient,
    id: string,
    body: UpdateBody,
  ): Promise<Application> {
    await client.PATCH('/applications/{application}', {
      params: { path: { application: id } },
      body,
    })

    // Re-fetched so the URL below has the organisation and default environment on it.
    return resolveApplication({ client, ui, interactive: false }, id)
  }

  /**
   * Multipart, so the global JSON content type has to come back off — `null` removes a header in
   * `openapi-fetch` — and `fetch` writes its own with the boundary on it.
   */
  protected async uploadAvatar(client: CloudClient, id: string, path: string): Promise<void> {
    const { loadAvatar } = await import('../../core/avatars.js')
    const { bytes, extension } = await loadAvatar(path)

    await client.POST('/applications/{application}/avatar', {
      params: { path: { application: id } },
      body: { avatar: new Blob([bytes]) },
      bodySerializer: (body) => {
        const form = new FormData()

        form.append('avatar', body.avatar, `avatar.${extension}`)

        return form
      },
      headers: { 'Content-Type': null },
    })
  }
}
