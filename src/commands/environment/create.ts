import { Args, Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import type { CloudClient } from '../../api/client.js'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { allOf, type Form } from '@laravel/baton/core'
import { fetchEdgeNetworks, findEdgeNetwork } from '../../core/resolve-edge-network.js'
import { resolveApplication } from '../../core/resolvers.js'
import { applicationUrl } from '../../models/application.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { EdgeNetwork, Environment } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { cloud } from '../../core/laravel-cli.js'

export default class EnvironmentCreate extends CloudCommand {
  static override description = 'Create a new environment'

  static override aliases = ['env:create']

  static override args = {
    application: Args.string({ description: 'The application ID' }),
  }

  static override examples = cli(
    'environment:create',
    'environment:create my-app --name=staging --branch=develop',
    'environment:create my-app --name=staging --branch=develop --edge-network=my-edge',
  )

  static override flags = {
    name: Flags.string({ description: 'Environment name' }),
    branch: Flags.string({ description: 'Git branch' }),
    'edge-network': Flags.string({
      description: `Edge network ID or name, if not the organization's preferred one (see ${cloud()} edge-network:list)`,
    }),
    'build-command': Flags.string({ description: 'Build command to run on deploy' }),
    cluster: Flags.string({
      description: `Dedicated cluster ID to deploy to (see ${cloud()} dedicated-cluster:list)`,
    }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentCreate)
    const { ui, client, context } = await this.begin('Create Environment', flags)

    const form = this.form(ui, { flags, args })

    const application = await resolveApplication(context, args.application)

    // Resolved before anything is asked, so a mistyped network fails before the prompts rather
    // than after them.
    const edgeNetwork =
      flags['edge-network'] === undefined
        ? undefined
        : await ui.spin('Fetching edge networks...', () =>
            findEdgeNetwork(context, flags['edge-network'] ?? ''),
          )

    // Only worth asking when there is a choice: most organizations have just the shared network.
    const offered =
      edgeNetwork === undefined && context.interactive
        ? await ui.spin('Fetching edge networks...', () =>
            allOf((page) => fetchEdgeNetworks(context, {}, page), 'edge networks').catch(() => []),
          )
        : []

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

      const edgeNetworkId =
        offered.length > 1 ? await this.askEdgeNetwork(form, ui, offered) : edgeNetwork?.id

      if (offered.length <= 1) {
        form.declare('edge_network_id', { flag: 'edge-network' })
      }

      // Never asked for, but declared so a rejection can name the value we sent.
      const buildCommand = form.declare('build_command')
      const clusterId = form.declare('cluster_id', { flag: 'cluster' })

      const body: RequestBody<'/applications/{application}/environments', 'post'> = {
        name,
        branch: onBranch,
        ...(edgeNetworkId === undefined || edgeNetworkId === ''
          ? {}
          : { edge_network_id: edgeNetworkId }),
        ...(buildCommand === undefined || buildCommand === ''
          ? {}
          : { build_command: buildCommand }),
        ...(clusterId === undefined || clusterId === '' ? {} : { cluster_id: clusterId }),
      }

      return ui.spin('Creating environment...', () =>
        this.createEnvironment(client, application.id, body),
      )
    })

    this.respond(environment)

    ui.details([
      { label: 'Dashboard URL', value: applicationUrl(application, environment.name) },
      { label: 'Web URL', value: environment.url },
    ])
  }

  /** The organization default is the empty value, which sends nothing. */
  protected askEdgeNetwork(form: Form, ui: Ui, networks: readonly EdgeNetwork[]): Promise<string> {
    return form.field('edge_network_id', {
      flag: 'edge-network',
      prompt: (current) =>
        ui.select({
          label: 'Edge network',
          options: [
            { value: '', label: 'Organization default' },
            ...networks.map((network) => ({ value: network.id, label: network.name })),
          ],
          defaultValue: current ?? '',
          info: (option) => (option?.value === '' ? undefined : option?.value),
        }),
    })
  }

  /** Lazily imported: it shells out through execa, which a JSON run should not pay to load. */
  protected async currentBranch(): Promise<string> {
    const { currentBranch } = await import('../../core/git.js')

    return (await currentBranch().catch(() => null)) ?? ''
  }

  protected async createEnvironment(
    client: CloudClient,
    applicationId: string,
    body: RequestBody<'/applications/{application}/environments', 'post'>,
  ): Promise<Environment> {
    const { data } = await client.POST('/applications/{application}/environments', {
      params: { path: { application: applicationId } },
      body,
    })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created environment.')
    }

    return EnvironmentModel.fromResource(sameResource(data.data), data.included)
  }
}
