import { Flags } from '@oclif/core'
import { defaultRegion } from '../../core/default-region.js'
import { fetchRegions } from '../../core/regions.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'

const MAX_CONNECTIONS = [100, 200, 500, 2000, 5000, 10000]

export default class WebsocketClusterCreate extends CloudCommand {
  static override description = 'Create a WebSocket cluster'

  static override aliases = ['ws-cluster:create']

  static override examples = [
    '<%= config.bin %> websocket-cluster:create',
    '<%= config.bin %> websocket-cluster:create --name=main --max-connections=500',
  ]

  static override flags = {
    name: Flags.string({ description: 'Cluster name' }),
    region: Flags.string({ description: 'Region' }),
    'max-connections': Flags.string({ description: 'Maximum connections per server' }),
  }

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { flags } = await this.parse(WebsocketClusterCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Creating WebSocket Cluster')

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags })

    const cluster = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Cluster name', defaultValue: current ?? '', required: true }),
      })

      const regions = await ui.spin('Fetching regions...', () => fetchRegions(context))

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
        this.failAndExit(
          `Unknown region [${chosenRegion}]. Use one of: ${regions.map((candidate) => candidate.value).join(', ')}.`,
        )
      }

      const maxConnections = await form.field<number>('max_connections', {
        prompt: (current) =>
          ui
            .select({
              label: 'Max connections',
              options: MAX_CONNECTIONS.map((value) => ({
                value: String(value),
                label: String(value),
              })),
              defaultValue: String(current ?? MAX_CONNECTIONS[0]),
            })
            .then(Number),
        fallback: () => MAX_CONNECTIONS[0],
        parse: Number,
      })

      return ui.spin('Creating WebSocket cluster...', async () => {
        const { data } = await client.POST('/websocket-servers', {
          // `type` is required and the API takes exactly one value; the PHP hard-codes it too.
          body: { name, type: 'reverb', region, max_connections: maxConnections },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created cluster.')
        }

        return WebsocketClusterModel.fromResource(data.data)
      })
    })

    this.emitJsonAndExit(cluster)

    ui.success(`WebSocket cluster created: ${cluster.name}`)
    ui.outro()
  }
}
