import { Args, Flags } from '@oclif/core'
import type { RequestBody, WebsocketServerMaxConnection } from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'
import type { WebsocketCluster } from '../../models/types.js'

const MAX_CONNECTIONS: WebsocketServerMaxConnection[] = [100, 200, 500, 2000, 5000, 10000]

/** The API takes one of six numbers, so anything else is a bad flag rather than a bad request. */
const maxConnectionsFrom = (value: string | number): WebsocketServerMaxConnection =>
  oneOf(MAX_CONNECTIONS, Number(value)) ?? 100

/**
 * `max_connections` has no flag of its own — the PHP's signature never grew one — so it can only
 * be reached through the multiselect.
 */
const FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'max_connections', label: 'Max connections' },
] as const

type Body = RequestBody<'/websocket-servers/{websocketServer}', 'patch'>

export default class WebsocketClusterUpdate extends CloudCommand {
  static override description = 'Update a WebSocket cluster'

  static override aliases = ['ws-cluster:update']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> websocket-cluster:update',
    '<%= config.bin %> websocket-cluster:update --name=new-name',
  ]

  static override flags = {
    name: Flags.string({ description: 'Cluster name' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating WebSocket Cluster')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const cluster = await resolveWebsocketCluster(context, args.cluster)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    if (typeof flags.name === 'string') {
      this.reportChange(ui, 'Name', cluster.name, flags.name)
    }

    await this.confirmUpdate(ui, 'websocket cluster', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        if (field.key === 'name') {
          body.name = await form.field<string>('name', {
            prompt: (current) =>
              ui.text({
                label: 'Cluster name',
                defaultValue: current ?? cluster.name,
                required: true,
              }),
          })

          continue
        }

        body.max_connections = await form.field<WebsocketServerMaxConnection>('max_connections', {
          prompt: (current) =>
            ui
              .select({
                label: 'Max connections',
                options: MAX_CONNECTIONS.map((value) => ({
                  value: String(value),
                  label: String(value),
                })),
                defaultValue: String(current ?? cluster.maxConnections),
              })
              .then((value) => maxConnectionsFrom(value)),
          parse: maxConnectionsFrom,
        })
      }

      return ui.spin('Updating WebSocket cluster...', () => update(context, cluster.id, body))
    })

    this.emitJsonAndExit(updated)

    ui.success(`WebSocket cluster updated: ${updated.name}`)
    ui.outro()
  }
}

async function update(context: ResolverContext, id: string, body: Body): Promise<WebsocketCluster> {
  await context.client.PATCH('/websocket-servers/{websocketServer}', {
    params: { path: { websocketServer: id } },
    body,
  })

  return resolveWebsocketCluster(context, id, { announce: false })
}
