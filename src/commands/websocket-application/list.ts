import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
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

  static override examples = [
    '<%= config.bin %> websocket-application:list',
    '<%= config.bin %> websocket-application:list --json',
  ]

  static override jsonModel = WebsocketApplicationModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('WebSocket Applications')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const cluster = await resolveWebsocketCluster(context, args.cluster)

    const applications = await ui.spin('Fetching WebSocket applications...', () =>
      fetchWebsocketApplications(context, cluster.id),
    )

    this.emitJsonAndExit(applications)

    if (applications.length === 0) {
      ui.warning('No WebSocket applications found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'App ID', 'Max connections', 'Created At'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'WebSocket application' }),
      rows: applications.map((application) => [
        application.id,
        application.name,
        application.appId,
        String(application.maxConnections),
        dateTime(application.createdAt) ?? '—',
      ]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const application = applications[chosen]

      if (application !== undefined) {
        await this.config.runCommand('websocket-application:get', [application.id])
      }
    }
  }
}
