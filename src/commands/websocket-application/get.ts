import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import {
  fetchWebsocketApplication,
  resolveWebsocketApplication,
} from '../../core/resolve-websocket.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'
import { timestamp } from '../../core/format.js'
import { mask } from '../../core/sensitive.js'

export default class WebsocketApplicationGet extends CloudCommand {
  static override description = 'Get WebSocket application details'

  static override aliases = ['ws-app:get']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli(
    'websocket-application:get',
    'websocket-application:get my-app --json',
  )

  static override jsonModel = WebsocketApplicationModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(WebsocketApplicationGet)
    const { ui, context } = await this.begin('WebSocket Application Details', flags)
    const resolved = await resolveWebsocketApplication(context, args.application, {
      announce: false,
    })

    // Resolving may only have listed it, and a listed application carries no key or secret.
    const application =
      (await ui.spin('Fetching WebSocket application...', () =>
        fetchWebsocketApplication(context, resolved.id),
      )) ?? resolved

    const reveal = flags['show-sensitive'] === true

    this.emitJsonAndExit(application)

    ui.dataList([
      ['Name', application.name],
      ['ID', application.id],
      ['App ID', application.appId],
      ['Key', application.key],
      // Masked so it can be shown; it was masked and then never shown.
      ['Secret', mask(application.secret, reveal)],
      ['Max Connections', String(application.maxConnections)],
      ['Ping Interval', String(application.pingInterval)],
      ['Activity Timeout', String(application.activityTimeout)],
      ['Max Message Size', String(application.maxMessageSize)],
      ['Created At', timestamp(application.createdAt)],
    ])
  }
}
