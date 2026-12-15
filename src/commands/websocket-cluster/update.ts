import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveWebsocketCluster } from '../../core/resolve-websocket.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { WebsocketClusterModel } from '../../models/websocket-cluster.js'
import type { WebsocketCluster } from '../../models/types.js'
import {
  fetchWebsocketClusterTypes,
  requireMaxConnections,
  requireType,
  tierOptions,
} from '../../core/websocket.js'
import { cloud } from '../../core/laravel-cli.js'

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

  static override examples = cli(
    'websocket-cluster:update',
    'websocket-cluster:update --name=new-name',
  )

  static override flags = {
    name: Flags.string({ description: 'Cluster name' }),
    'max-connections': Flags.string({
      description: `Most concurrent connections (see ${cloud()} websocket-cluster:types)`,
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = WebsocketClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketClusterUpdate)
    const { ui, context } = await this.begin('Update WebSocket Cluster', flags)
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const cluster = await resolveWebsocketCluster(context, args.cluster)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    // Fetched only when the tier is changing: it is the only field the plan decides.
    const type = changing.some((field) => field.key === 'max_connections')
      ? requireType(
          await ui.spin('Fetching WebSocket cluster types...', () =>
            fetchWebsocketClusterTypes(context),
          ),
          cluster.type,
        )
      : null

    if (typeof flags.name === 'string') {
      ui.change('Name', cluster.name, flags.name)
    }

    if (type !== null && typeof flags['max-connections'] === 'string') {
      ui.change(
        'Max connections',
        cluster.maxConnections,
        String(requireMaxConnections(type, flags['max-connections'])),
      )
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

        if (type === null) {
          continue
        }

        body.max_connections = await form.field<number>('max_connections', {
          prompt: (current) =>
            ui
              .select({
                label: 'Max connections',
                options: tierOptions(type),
                defaultValue: String(current ?? cluster.maxConnections),
              })
              .then((value) => requireMaxConnections(type, value)),
          parse: (value) => requireMaxConnections(type, value),
        })
      }

      return ui.spin('Updating WebSocket cluster...', () => update(context, cluster.id, body))
    })

    this.respond(updated)

    ui.success(`WebSocket cluster \`${updated.name}\` updated.`)
  }
}

async function update(context: ResolverContext, id: string, body: Body): Promise<WebsocketCluster> {
  await context.client.PATCH('/websocket-servers/{websocketServer}', {
    params: { path: { websocketServer: id } },
    body,
  })

  return resolveWebsocketCluster(context, id, { announce: false })
}
