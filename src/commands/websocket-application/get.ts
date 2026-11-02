import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import {
  fetchWebsocketApplication,
  resolveWebsocketApplication,
} from '../../core/resolve-websocket.js'
import { WebsocketApplicationModel } from '../../models/websocket-application.js'
import { timestamp } from '../../core/format.js'
import { mask } from '@laravel/baton/core'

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

    this.respond(application)

    ui.details([
      { label: 'Name', value: application.name },
      { label: 'ID', value: application.id },
      { label: 'App ID', value: application.appId },
      { label: 'Key', value: application.key },
      // Masked so it can be shown; it was masked and then never shown.
      { label: 'Secret', value: mask(application.secret, reveal) },
      { label: 'Max Connections', value: String(application.maxConnections) },
      { label: 'Ping Interval', value: String(application.pingInterval) },
      { label: 'Activity Timeout', value: String(application.activityTimeout) },
      { label: 'Max Message Size', value: String(application.maxMessageSize) },
      { label: 'Created At', value: timestamp(application.createdAt) },
    ])
  }
}
