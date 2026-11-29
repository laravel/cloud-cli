import { Flags } from '@oclif/core'
import { oneOf } from '../../api/requests.js'
import { toPage } from '../../api/pages.js'
import {
  modelGatewayPeriodValues as PERIODS,
  pathsModelGatewayLogsGetParametersQuerySortValues as SORTS,
} from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { dateTime } from '../../core/format.js'
import { filterValue } from '../../core/list-filters.js'
import { formatMetric } from '../../core/metrics.js'
import { announceOrganization } from '../../core/resolvers.js'
import { fromWire, ModelGatewayLogModel } from '../../models/model-gateway-log.js'
import type { ModelGatewayLog } from '../../models/types.js'
import { cli, listFlags } from '@laravel/baton/oclif'

const status = (log: ModelGatewayLog): string =>
  log.clientCancelled
    ? 'Canceled'
    : log.statusCode === null
      ? log.success
        ? 'OK'
        : 'Failed'
      : String(log.statusCode)

export default class ModelGatewayLogs extends CloudCommand {
  static override description =
    "List the requests the organization's keys sent to the Model gateway, newest first"

  static override examples = cli('model-gateway:logs', 'model-gateway:logs --period=7d --json')

  static override flags = {
    ...listFlags,
    period: Flags.string({
      description: `How far back to look (${PERIODS.join(', ')}). Defaults to 24h`,
    }),
    sort: Flags.string({ description: `Sort order (${SORTS.join(', ')})` }),
  }

  static override jsonModel = ModelGatewayLogModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayLogs)
    const { ui, client, context } = await this.begin('Model Gateway Logs', flags)

    const period = oneOf(PERIODS, filterValue('period', flags.period, PERIODS))
    const sort = oneOf(SORTS, filterValue('sort', flags.sort, SORTS))

    await announceOrganization(context)

    await this.browse(
      ui,
      async (page) => {
        const { data } = await client.GET('/model-gateway/logs', {
          params: {
            query: {
              page,
              ...(period === undefined ? {} : { period }),
              ...(sort === undefined ? {} : { sort }),
            },
          },
        })

        return toPage(data, fromWire)
      },
      {
        label: 'Request',
        fetching: 'Fetching requests...',
        empty: 'No requests in this period. Requests appear about a minute after they finish.',
        id: (log) => log.id,
        columns: {
          headers: ['ID', 'Time', 'Model', 'Key', 'Status', 'Duration', 'Tokens', 'Cost'],
          row: (log) => [
            log.id,
            dateTime(log.createdAt) ?? '—',
            log.model,
            log.keyId ?? '—',
            status(log),
            formatMetric(log.durationMs, 'milliseconds'),
            `${log.inputTokens.toLocaleString('en-US')} in · ${log.outputTokens.toLocaleString('en-US')} out`,
            formatMetric(log.cost, 'dollars'),
          ],
        },
      },
    )
  }
}
