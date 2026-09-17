import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import {
  fetchWebsocketApplication,
  resolveWebsocketApplication,
} from '../../core/resolve-websocket.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'
import { timestamp } from '../../core/format.js'

export default class WebsocketApplicationGet extends CloudCommand {
  static override description = 'Get WebSocket application details'

  static override aliases = ['ws-app:get']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> websocket-application:get',
    '<%= config.bin %> websocket-application:get my-app --json',
  ]

  static override jsonModel = WebsocketApplicationModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('WebSocket Application Details')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const resolved = await resolveWebsocketApplication(context, args.application, {
      announce: false,
    })

    // Resolving may only have listed it, and a listed application carries no key or secret.
    const application =
      (await ui.spin('Fetching WebSocket application...', () =>
        fetchWebsocketApplication(context, resolved.id),
      )) ?? resolved

    this.emitJsonAndExit(application)

    ui.dataList([
      ['Name', application.name],
      ['ID', application.id],
      ['App ID', application.appId],
      ['Key', application.key],
      ['Max Connections', String(application.maxConnections)],
      ['Ping Interval', String(application.pingInterval)],
      ['Activity Timeout', String(application.activityTimeout)],
      ['Max Message Size', String(application.maxMessageSize)],
      ['Created At', timestamp(application.createdAt)],
    ])
  }
}
