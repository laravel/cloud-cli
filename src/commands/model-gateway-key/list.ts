import { Flags } from '@oclif/core'
import { oneOf } from '../../api/requests.js'
import { pathsModelGatewayKeysGetParametersQuerySortValues as SORTS } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import {
  fetchModelGatewayKeys,
  MODEL_GATEWAY_KEY_COLUMNS,
} from '../../core/resolve-model-gateway.js'
import { announceOrganization } from '../../core/resolvers.js'
import { ModelGatewayKeyModel } from '../../models/model-gateway-key.js'
import { cli, listFlags } from '@laravel/baton/oclif'

export default class ModelGatewayKeyList extends CloudCommand {
  static override description =
    'List Model gateway keys, including keys revoked in the last 14 days'

  static override examples = cli('model-gateway-key:list', 'model-gateway-key:list --json')

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    sort: Flags.string({ description: `Sort order (${SORTS.join(', ')})` }),
  }

  static override jsonModel = ModelGatewayKeyModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayKeyList)
    const { ui, context } = await this.begin('Model Gateway Keys', flags)

    const name = filterValue('name', flags.name)
    const sort = oneOf(SORTS, filterValue('sort', flags.sort, SORTS))

    await announceOrganization(context)

    await this.browse(
      ui,
      (page, search) => fetchModelGatewayKeys(context, page, { name: search ?? name, sort }),
      {
        label: 'Model gateway key',
        fetching: 'Fetching keys...',
        filtersByName: true,
        empty: 'No Model gateway keys found.',
        id: (key) => key.id,
        columns: MODEL_GATEWAY_KEY_COLUMNS,
        opens: 'model-gateway-key:get',
      },
    )
  }
}
