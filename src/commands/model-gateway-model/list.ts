import { Flags } from '@oclif/core'
import { modelGatewayFormatValues, modelGatewayProviderValues } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { fetchGatewayModels, GATEWAY_MODEL_COLUMNS } from '../../core/resolve-model-gateway.js'
import { GatewayModelModel } from '../../models/gateway-model.js'
import { cli, listFlags } from '@laravel/baton/oclif'

export default class ModelGatewayModelList extends CloudCommand {
  static override description = 'List the models you can call through the Model gateway'

  static override examples = cli(
    'model-gateway-model:list',
    'model-gateway-model:list --provider=openai,anthropic --json',
  )

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    id: Flags.string({ description: 'Filter by ID or alias' }),
    provider: Flags.string({
      description: `Filter by provider, comma-separated (${modelGatewayProviderValues.join(', ')})`,
    }),
    format: Flags.string({
      description: `Filter by API format, comma-separated (${modelGatewayFormatValues.join(', ')})`,
    }),
  }

  static override jsonModel = GatewayModelModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayModelList)
    const { ui, context } = await this.begin('Model Gateway Models', flags)

    const filters = {
      name: filterValue('name', flags.name),
      id: filterValue('id', flags.id),
      provider: commaList('provider', flags.provider, modelGatewayProviderValues),
      format: commaList('format', flags.format, modelGatewayFormatValues),
    }

    await this.browse(
      ui,
      (page, search) =>
        fetchGatewayModels(context, page, { ...filters, name: search ?? filters.name }),
      {
        label: 'Model',
        fetching: 'Fetching models...',
        filtersByName: true,
        empty: 'No models found.',
        id: (model) => model.id,
        columns: GATEWAY_MODEL_COLUMNS,
        opens: 'model-gateway-model:get',
      },
    )
  }
}

/** The API takes several values joined by commas; each is checked so a typo costs no request. */
function commaList(
  flag: string,
  value: string | undefined,
  allowed: readonly string[],
): string | undefined {
  const given = filterValue(flag, value)

  if (given === undefined) {
    return undefined
  }

  const values = given.split(',').map((part) => part.trim())
  const unknown = values.filter((part) => !allowed.includes(part))

  if (unknown.length > 0) {
    throw new CloudError(
      `Unknown --${flag} [${unknown.join(', ')}]. Use one of: ${allowed.join(', ')}.`,
      { code: 'invalid_usage' },
    )
  }

  return values.join(',')
}
