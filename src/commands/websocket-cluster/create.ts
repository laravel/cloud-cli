import { Flags } from '@oclif/core'
import { defaultRegion } from '../../core/default-region.js'
import { fetchRegions } from '../../core/regions.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'
import {
  creatableType,
  fetchWebsocketClusterTypes,
  requireMaxConnections,
  smallestTier,
  tierOptions,
} from '../../core/websocket.js'
import { cloud } from '../../core/laravel-cli.js'

export default class WebsocketClusterCreate extends CloudCommand {
  static override description = 'Create a WebSocket cluster'

  static override aliases = ['ws-cluster:create']

  static override examples = cli(
    'websocket-cluster:create',
    'websocket-cluster:create --name=main --max-connections=500',
  )

  static override flags = {
    name: Flags.string({ description: 'Cluster name' }),
    region: Flags.string({ description: `Region (see ${cloud()} region:list)` }),
    'max-connections': Flags.string({
      description: `Most concurrent connections (see ${cloud()} websocket-cluster:types)`,
    }),
  }

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { flags } = await this.parse(WebsocketClusterCreate)
    const { ui, client, context } = await this.begin('Create WebSocket Cluster', flags)
    const form = this.form(ui, { flags })

    const type = creatableType(
      await ui.spin('Fetching WebSocket cluster types...', () =>
        fetchWebsocketClusterTypes(context),
      ),
    )

    const cluster = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Cluster name', defaultValue: current ?? '', required: true }),
      })

      const regions = (await ui.spin('Fetching regions...', () => fetchRegions(context))).filter(
        (region) => type.regions.includes(region.value),
      )

      const chosenRegion = await form.field<string>('region', {
        prompt: async (current) =>
          ui.select({
            label: 'Region',
            options: regions,
            defaultValue: current ?? (await defaultRegion(context)),
          }),
        fallback: () => defaultRegion(context),
      })

      const region = oneOf(
        regions.map((candidate) => candidate.value),
        chosenRegion,
      )

      if (region === undefined) {
        throw new CloudError(
          `Unknown region [${chosenRegion}]. Use one of: ${regions.map((candidate) => candidate.value).join(', ')}.`,
        )
      }

      const maxConnections = await form.field('max_connections', {
        prompt: (current) =>
          ui
            .select({
              label: 'Max connections',
              options: tierOptions(type),
              defaultValue: String(current ?? smallestTier(type)),
            })
            .then((value) => requireMaxConnections(type, value)),
        fallback: () => smallestTier(type),
        parse: (value) => requireMaxConnections(type, value),
      })

      return ui.spin('Creating WebSocket cluster...', async () => {
        const { data } = await client.POST('/websocket-servers', {
          // `type` is required and the API takes exactly one value.
          body: { name, type: 'reverb', region, max_connections: maxConnections },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created cluster.')
        }

        return WebsocketClusterModel.fromResource(data.data)
      })
    })

    this.respond(cluster)

    ui.success(`WebSocket cluster \`${cluster.name}\` created.`)
  }
}
