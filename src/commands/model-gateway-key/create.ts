import { Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { oneOf } from '../../api/requests.js'
import { modelGatewayKeyAccessLevelValues as LEVELS } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { accessLevelLabel, ACCESS_LEVELS } from '../../core/resolve-model-gateway.js'
import { announceOrganization } from '../../core/resolvers.js'
import { ModelGatewayKeyModel } from '../../models/model-gateway-key.js'
import { writeWarningJson } from '@laravel/baton/core'
import { cli } from '@laravel/baton/oclif'

export default class ModelGatewayKeyCreate extends CloudCommand {
  static override description = 'Create a key for calling the Model gateway'

  static override examples = cli(
    'model-gateway-key:create',
    'model-gateway-key:create --name=production --access-level=internal',
  )

  static override flags = {
    name: Flags.string({ description: 'Key name, unique among active keys' }),
    'access-level': Flags.string({
      description: `Where the key is accepted (${LEVELS.join(', ')}). Defaults to external`,
    }),
  }

  static override jsonModel = ModelGatewayKeyModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayKeyCreate)
    const { ui, client, context } = await this.begin('Create Model Gateway Key', flags)

    const form = this.form(ui, { flags })

    await announceOrganization(context)

    const key = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? '', required: true }),
      })

      const level = await form.field<string>('access_level', {
        flag: 'access-level',
        prompt: (current) =>
          ui.select({
            label: 'Access level',
            options: ACCESS_LEVELS.map((option) => ({ value: option.value, label: option.option })),
            defaultValue: current ?? 'external',
          }),
        fallback: () => 'external',
      })

      const accessLevel = oneOf(LEVELS, level)

      if (accessLevel === undefined) {
        throw new CloudError(`Unknown access level [${level}]. Use one of: ${LEVELS.join(', ')}.`, {
          code: 'invalid_usage',
        })
      }

      return ui.spin('Creating key...', async () => {
        const { data } = await client.POST('/model-gateway/keys', {
          body: { name, access_level: accessLevel },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created key.')
        }

        return ModelGatewayKeyModel.fromResource(sameResource(data.data), data.included)
      })
    })

    if (this.jsonEnabled() && flags['show-sensitive'] !== true) {
      writeWarningJson(
        'The key is masked and cannot be fetched again. Pass --show-sensitive when creating a key to include it.',
      )
    }

    this.respond(key)

    ui.success(`Model gateway key \`${key.name}\` created.`)

    // `--show-sensitive` governs what a script receives. A person is reading this, and it is the
    // only time the API ever sends the key.
    ui.details([
      { label: 'Name', value: key.name },
      { label: 'ID', value: key.id },
      { label: 'Key', value: key.key ?? '—' },
      { label: 'Access', value: accessLevelLabel(key.accessLevel) },
    ])

    ui.warning('Save this key now. It will not be shown again.')
    ui.info(
      `Give an environment the key as \`LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY\` with \`cloud environment:update --model-gateway-key-id=${key.id}\`.`,
    )
  }
}
