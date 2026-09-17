import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import {
  fetchWebsocketApplications,
  resolveWebsocketCluster,
} from '../../core/resolve-websocket.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'
import { dateTime } from '../../core/format.js'

export default class WebsocketApplicationList extends CloudCommand {
  static override description = 'List WebSocket applications for a cluster'

  static override aliases = ['ws-app:list']

  static override args = {
    cluster: Args.string({ description: 'The WebSocket cluster ID or name' }),
  }

  static override examples = cli('websocket-application:list', 'websocket-application:list --json')

  static override jsonModel = WebsocketApplicationModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationList)
    const { ui, context } = await this.begin('WebSocket Applications', flags)
    const cluster = await resolveWebsocketCluster(context, args.cluster)

    const applications = await ui.spin('Fetching WebSocket applications...', () =>
      fetchWebsocketApplications(context, cluster.id),
    )

    await this.browse(ui, applications, {
      label: 'WebSocket application',
      empty: 'No WebSocket applications found.',
      id: (application) => application.id,
      columns: {
        headers: ['ID', 'Name', 'App ID', 'Max connections', 'Created At'],
        row: (application) => [
          application.name,
          application.appId,
          String(application.maxConnections),
          dateTime(application.createdAt) ?? '—',
        ],
      },
      opens: 'websocket-application:get',
    })
  }
}
