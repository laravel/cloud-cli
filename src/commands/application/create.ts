import { Flags } from '@oclif/core'
import { basename } from 'node:path'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { fetchRegions } from '../../core/regions.js'
import { CloudError } from '../../core/errors.js'
import { ApplicationModel, applicationUrl } from '../../models/application.js'
import { resolveApplication } from '../../core/resolvers.js'
import type { Ui } from '../../ui/headless.js'
import type { Application } from '../../models/types.js'

type CloudRegion = components['schemas']['CloudRegion']
type SourceControlProviderType = components['schemas']['SourceControlProviderType']

export default class ApplicationCreate extends CloudCommand {
  static override description = 'Create a new application'

  static override aliases = ['app:create']

  static override examples = cli(
    'application:create',
    'application:create --name=my-app --repository=owner/repo --region=us-east-2',
  )

  static override flags = {
    name: Flags.string({ description: 'Application name' }),
    repository: Flags.string({ description: 'Repository (owner/repo format)' }),
    'source-provider': Flags.string({
      description:
        'Source provider (github, github_enterprise, gitlab, gitlab_self_hosted, bitbucket). Default: detected from the origin remote',
    }),
    region: Flags.string({ description: 'Application region (see cloud region:list)' }),
    'root-directory': Flags.string({
      description: 'Repository subdirectory containing the app (monorepos)',
    }),
    'build-command': Flags.string({ description: 'Build command to run on deploy' }),
    entrypoint: Flags.string({
      description:
        'Entrypoint, such as ./cmd/server for a Go package. Default: detected by Laravel Cloud',
    }),
    cluster: Flags.string({
      description: 'Dedicated cluster ID to deploy to (see cloud dedicated-cluster:list)',
    }),
  }

  static override jsonModel = ApplicationModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ApplicationCreate)
    const { ui, client, context } = await this.begin('Create Application', flags)
    const form = this.form(ui, { flags })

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

      const provider = await this.resolveProvider(
        ui,
        flags['source-provider'],
        repository,
        detected,
      )
      const regions = await ui.spin('Fetching regions...', () => fetchRegions(context))

      const region = await form.field('region', {
        prompt: async (current) =>
          ui.select({
            label: 'Region',
            options: regions,
            defaultValue: current ?? (await this.defaultRegion(ui, client)),
          }),
        fallback: () => this.defaultRegion(ui, client),
      })

      // Never asked for, but declared so a rejection can name the value we sent.
      // The API rejects a trailing slash, which is what shell completion gives you.
      const rootDirectory = form.declare('root_directory')?.replace(/\/+$/, '')
      const buildCommand = form.declare('build_command')
      const entrypoint = form.declare('entrypoint')
      const clusterId = form.declare('cluster_id', { flag: 'cluster' })

      return ui.spin('Creating application...', () =>
        this.createApplication(client, {
          name,
          repository,
          region,
          rootDirectory,
          provider,
          buildCommand,
          entrypoint,
          clusterId,
        }),
      )
    })

    this.respond(application)

    ui.success(applicationUrl(await this.refetch(ui, application.id)))
  }

  protected directoryName(): string {
    return basename(process.cwd())
  }

  // Lazily imported throughout: both shell out through execa, which a JSON run should not pay to
  // load, and an application created from flags alone never needs git at all.
  protected async detectedRepository(): Promise<string> {
    const { remoteRepo } = await import('../../core/git.js')

    return remoteRepo().catch(() => '')
  }

  /**
   * The flag wins, then the origin remote — but only when it is the same repository. Failing
   * both it is asked for rather than assumed, since guessing wrong points the application at a
   * host the organization cannot reach.
   */
  protected async resolveProvider(
    ui: Ui,
    flag: string | undefined,
    repository: string,
    detected: string,
  ): Promise<string> {
    const { detectProvider, SOURCE_PROVIDERS, SOURCE_PROVIDER_LABELS } =
      await import('../../core/source-providers.js')

    if (flag !== undefined && flag !== '') {
      const named = oneOf(Object.values(SOURCE_PROVIDERS), flag)

      if (named === undefined) {
        throw new CloudError(
          `Unknown source provider [${flag}]. Use one of: ${Object.values(SOURCE_PROVIDERS).join(', ')}`,
        )
      }

      return named
    }

    const provider = repository === detected ? await detectProvider() : null

    if (provider !== null) {
      return provider
    }

    if (!this.isInteractive) {
      return SOURCE_PROVIDERS.github
    }

    return ui.select({
      label: 'Source provider',
      options: Object.entries(SOURCE_PROVIDER_LABELS).map(([value, label]) => ({ value, label })),
      defaultValue: SOURCE_PROVIDERS.github,
    })
  }

  /**
   * Whichever region the organization already uses most, since a new application almost always
   * belongs beside the others. Falls back to `us-east-1`.
   */
  protected async defaultRegion(ui: Ui, client: CloudClient): Promise<string> {
    if (this.chosenRegion !== undefined) {
      return this.chosenRegion
    }

    // The first page only, as in `default-region.ts`: a fair sample, and not worth a walk.
    const { data } = await ui.spin('Fetching applications...', () => client.GET('/applications'))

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

  /** Re-fetched so the URL has the organization and default environment on it. */
  protected async refetch(ui: Ui, id: string): Promise<Application> {
    return resolveApplication({ client: await this.client(ui), ui, interactive: false }, id, {
      announce: false,
    })
  }

  protected async createApplication(
    client: CloudClient,
    input: {
      name: string
      repository: string
      region: string
      rootDirectory: string | undefined
      provider: string
      buildCommand: string | undefined
      entrypoint: string | undefined
      clusterId: string | undefined
    },
  ): Promise<Application> {
    const { data } = await client.POST('/applications', {
      body: {
        name: input.name,
        repository: input.repository,
        region: input.region as CloudRegion,
        source_control_provider_type: input.provider as SourceControlProviderType,
        ...(input.rootDirectory === undefined || input.rootDirectory === ''
          ? {}
          : { root_directory: input.rootDirectory }),
        ...(input.buildCommand === undefined || input.buildCommand === ''
          ? {}
          : { build_command: input.buildCommand }),
        ...(input.entrypoint === undefined || input.entrypoint === ''
          ? {}
          : { entrypoint: input.entrypoint }),
        ...(input.clusterId === undefined || input.clusterId === ''
          ? {}
          : { cluster_id: input.clusterId }),
      },
    })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created application.')
    }

    return ApplicationModel.fromResource(data.data, data.included)
  }
}
