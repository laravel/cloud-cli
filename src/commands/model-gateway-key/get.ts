import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { timestamp } from '../../core/format.js'
import {
  accessLevelLabel,
  budgetLabel,
  keyStatus,
  resolveModelGatewayKey,
} from '../../core/resolve-model-gateway.js'
import { dollars } from '../../models/model-gateway-credits.js'
import { keyHint, ModelGatewayKeyModel } from '../../models/model-gateway-key.js'
import { cli } from '@laravel/baton/oclif'

export default class ModelGatewayKeyGet extends CloudCommand {
  static override description = 'Get Model gateway key details'

  static override args = {
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = cli('model-gateway-key:get', 'model-gateway-key:get production --json')

  static override jsonModel = ModelGatewayKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ModelGatewayKeyGet)
    const { ui, context } = await this.begin('Model Gateway Key Details', flags)

    const key = await resolveModelGatewayKey(context, args.key, { announce: false })

    this.respond(key)

    ui.details([
      { label: 'Name', value: key.name },
      { label: 'ID', value: key.id },
      { label: 'Key', value: keyHint(key) },
      { label: 'Access', value: accessLevelLabel(key.accessLevel) },
      { label: 'Budget', value: budgetLabel(key.budgetCents) },
      {
        label: 'Spent This Period',
        value: key.spendCents === null ? null : dollars(key.spendCents),
      },
      ...(key.budgetRemainingCents === null
        ? []
        : [{ label: 'Budget Remaining', value: dollars(key.budgetRemainingCents) }]),
      ...(key.budgetResetsAt === null
        ? []
        : [{ label: 'Budget Resets At', value: timestamp(key.budgetResetsAt) }]),
      ...(key.budgetExhaustedAt === null
        ? []
        : [{ label: 'Budget Reached At', value: timestamp(key.budgetExhaustedAt) }]),
      { label: 'Status', value: keyStatus(key) },
      {
        label: 'Environments',
        value: key.environments.map((environment) => environment.name).join(', ') || null,
      },
      { label: 'Last Used', value: timestamp(key.lastAccessedAt) },
      ...(key.revokedAt === null ? [] : [{ label: 'Revoked At', value: timestamp(key.revokedAt) }]),
      { label: 'Created At', value: timestamp(key.createdAt) },
    ])
  }
}
