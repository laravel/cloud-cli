import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { fetchWebsocketClusterTypes } from '../../core/websocket.js'

/** A blank line after every stacked cell but the last row's, since the table draws no separators. */
const stack = (values: readonly string[], isLast: boolean): string =>
  [...values, ...(isLast ? [] : [''])].join('\n')

export default class WebsocketClusterTypes extends CloudCommand {
  static override description =
    'List available WebSocket cluster types, regions and max connection tiers'

  static override aliases = ['ws-cluster:types']

  static override examples = cli('websocket-cluster:types', 'websocket-cluster:types --json')

  async run(): Promise<void> {
    const { flags } = await this.parse(WebsocketClusterTypes)
    const { ui, context } = await this.begin('WebSocket Cluster Types', flags)
    const types = await ui.spin('Fetching WebSocket cluster types...', () =>
      fetchWebsocketClusterTypes(context),
    )

    this.respond(types)

    if (types.length === 0) {
      ui.warning('No WebSocket cluster types found.')

      return
    }

    ui.table({
      // Values, not labels: this is where `--max-connections` sends people to look them up.
      headers: ['Type', 'Name', 'Available', 'Regions', 'Max Connections'],
      rows: types.map((type, index) => {
        const isLast = index === types.length - 1

        return [
          type.type,
          type.label,
          type.available ? 'Yes' : 'No',
          stack(type.regions, isLast),
          stack(
            type.maxConnections.map((tier) =>
              tier.available ? String(tier.value) : `${tier.value} (not on plan)`,
            ),
            isLast,
          ),
        ]
      }),
    })
  }
}
