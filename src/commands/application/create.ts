import { Flags } from '@oclif/core'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { ApplicationModel } from '../../models/application.js'
import type { Application } from '../../models/types.js'

type CloudRegion = components['schemas']['CloudRegion']
type SourceControlProviderType = components['schemas']['SourceControlProviderType']

export default class ApplicationCreate extends CloudCommand {
  static override description = 'Create a new application'

  static override aliases = ['app:create']

  static override examples = [
    '<%= config.bin %> application:create',
    '<%= config.bin %> application:create --name=my-app --repository=owner/repo --region=us-east-2',
  ]

  static override flags = {
    name: Flags.string({ description: 'Application name' }),
    repository: Flags.string({ description: 'Repository (owner/repo format)' }),
    'source-provider': Flags.string({
      description:
        'Source provider (github, gitlab, gitlab_self_hosted, bitbucket). Default: detected from the origin remote',
    }),
    region: Flags.string({ description: 'Application region' }),
    'root-directory': Flags.string({
      description: 'Repository subdirectory containing the app (monorepos)',
    }),
  }

  static override jsonModel = ApplicationModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ApplicationCreate)

    this.parsedFlags = flags

    const ui = await this.ui()
    const form = this.form(ui, { flags })

    ui.intro('Creating Application')

    const application = await form.submit(async () => {
      const name = await form.field('name', {
        prompt: (current) =>
          ui.text({
            label: 'Name',
            defaultValue: current ?? this.directoryName(),
            required: true,
          }),
        fallback: () => this.directoryName(),
      })

      const detected = await this.detectedRepository()

      const repository = await form.field('repository', {
        prompt: (current) =>
          ui.text({ label: 'Repository', defaultValue: current ?? detected, required: true }),
        fallback: () => (detected === '' ? undefined : detected),
      })

      const provider = await this.resolveProvider(flags['source-provider'], repository, detected)
      const regions = await ui.spin('Fetching regions...', () => this.fetchRegions())

      const region = await form.field('region', {
        prompt: async (current) =>
          ui.select({
            label: 'Region',
            options: regions,
            defaultValue: current ?? (await this.defaultRegion()),
          }),
        fallback: () => this.defaultRegion(),
      })

      // Never asked for, but declared so a rejection can name the value we sent.
      const rootDirectory = form.declare('root_directory')

      return ui.spin('Creating application...', () =>
        this.createApplication({ name, repository, region, rootDirectory, provider }),
      )
    })

    this.emitJsonAndExit(application)

    ui.success(`https://cloud.laravel.com/applications/${application.id}`)
    ui.outro()
  }

  protected directoryName(): string {
    return process.cwd().split('/').filter(Boolean).at(-1) ?? ''
  }

  // Lazily imported throughout: both shell out through execa, which a JSON run should not pay to
  // load, and an application created from flags alone never needs git at all.
  protected async detectedRepository(): Promise<string> {
    const { remoteRepo } = await import('../../core/git.js')

    return remoteRepo().catch(() => '')
  }

  /** The flag wins; otherwise the origin remote decides, but only if it is the same repository. */
  protected async resolveProvider(
    flag: string | undefined,
    repository: string,
    detected: string,
  ): Promise<string> {
    if (flag !== undefined && flag !== '') {
      return flag
    }

    const { detectProvider, SOURCE_PROVIDERS } = await import('../../core/source-providers.js')
    const provider = repository === detected ? await detectProvider() : null

    return provider ?? SOURCE_PROVIDERS.github
  }

  /**
   * Whichever region the organisation already uses most, since a new application almost always
   * belongs beside the others. Falls back to the region the PHP CLI has always defaulted to.
   */
  protected async defaultRegion(): Promise<string> {
    if (this.chosenRegion !== undefined) {
      return this.chosenRegion
    }

    const { data } = await this.client().GET('/applications')
    const counts = new Map<string, number>()

    for (const resource of data?.data ?? []) {
      const region = resource.attributes?.region

      if (region !== undefined) {
        counts.set(region, (counts.get(region) ?? 0) + 1)
      }
    }

    const [most] = [...counts.entries()].sort(([, a], [, b]) => b - a)

    this.chosenRegion = most?.[0] ?? 'us-east-2'

    return this.chosenRegion
  }

  private chosenRegion: string | undefined

  protected async fetchRegions(): Promise<{ value: string; label: string }[]> {
    const { data } = await this.client().GET('/meta/regions')

    return (data?.data ?? []).map((region) => ({
      value: region.region,
      label: `${region.flag} ${region.label}`,
    }))
  }

  protected async createApplication(input: {
    name: string
    repository: string
    region: string
    rootDirectory: string | undefined
    provider: string
  }): Promise<Application> {
    const { data } = await this.client().POST('/applications', {
      body: {
        name: input.name,
        repository: input.repository,
        region: input.region as CloudRegion,
        source_control_provider_type: input.provider as SourceControlProviderType,
        ...(input.rootDirectory === undefined || input.rootDirectory === ''
          ? {}
          : { root_directory: input.rootDirectory }),
      },
    })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created application.')
    }

    return ApplicationModel.fromResource(data.data, data.included)
  }
}
