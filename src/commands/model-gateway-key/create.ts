import { relative } from 'node:path'
import { Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { oneOf, type RequestBody } from '../../api/requests.js'
import { modelGatewayKeyAccessLevelValues as LEVELS } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { envVariableTarget, writeEnvVariable } from '../../core/env-file.js'
import { CloudError } from '../../core/errors.js'
import { detectProject } from '../../core/project.js'
import {
  accessLevelLabel,
  ACCESS_LEVELS,
  budgetCents,
  budgetLabel,
  budgetProblem,
} from '../../core/resolve-model-gateway.js'
import { announceOrganization } from '../../core/resolvers.js'
import { ModelGatewayKeyModel } from '../../models/model-gateway-key.js'
import type { ModelGatewayKey } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { writeWarningJson } from '@laravel/baton/core'
import { cli } from '@laravel/baton/oclif'
import { cloud } from '../../core/laravel-cli.js'

const VARIABLE = 'LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY'
const INTERNAL_SAVED =
  'An internal key is accepted only from attached environments on Laravel Cloud, so calls from this machine with the saved key will be refused.'

export default class ModelGatewayKeyCreate extends CloudCommand {
  static override description = 'Create a key for calling the Model gateway'

  static override examples = cli(
    'model-gateway-key:create',
    'model-gateway-key:create --name=production --access-level=internal',
    'model-gateway-key:create --name=staging --budget=50',
    'model-gateway-key:create --name=local --save-env',
  )

  static override flags = {
    name: Flags.string({ description: 'Key name, unique among active keys' }),
    'access-level': Flags.string({
      description: `Where the key is accepted (${LEVELS.join(', ')}). Defaults to external`,
    }),
    budget: Flags.string({
      description: 'The most the key may spend each billing period, in dollars. Omit for no budget',
    }),
    'save-env': Flags.boolean({
      description: `Save the key to this project's env file as ${VARIABLE}`,
    }),
  }

  static override jsonModel = ModelGatewayKeyModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayKeyCreate)
    const { ui, client, context } = await this.begin('Create Model Gateway Key', flags)

    const form = this.form(ui, { flags })
    const savesEnv = flags['save-env'] === true
    let warnedInternal = false

    await announceOrganization(context)

    const key = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? '', required: true }),
      })

      const level = await form.field<string>('access_level', {
        flag: 'access-level',
        // An internal key would refuse calls from the machine `--save-env` saves it to, so there
        // is nothing to ask. A rejected answer is still asked about.
        prompt: async (current) => {
          if (savesEnv && current === undefined) {
            ui.value('Access level', 'External')

            return 'external'
          }

          return ui.select({
            label: 'Access level',
            options: ACCESS_LEVELS.map((option) => ({ value: option.value, label: option.option })),
            defaultValue: current ?? 'external',
          })
        },
        fallback: () => 'external',
      })

      const accessLevel = oneOf(LEVELS, level)

      if (accessLevel === undefined) {
        throw new CloudError(`Unknown access level [${level}]. Use one of: ${LEVELS.join(', ')}.`, {
          code: 'invalid_usage',
        })
      }

      // Once: a 422 replays this body, and the answer stands.
      if (savesEnv && accessLevel === 'internal' && !warnedInternal) {
        warnedInternal = true

        if (this.jsonEnabled()) {
          writeWarningJson(INTERNAL_SAVED)
        } else {
          ui.warning(INTERNAL_SAVED)
        }
      }

      const budget = await form.field<string>('budget_cents', {
        flag: 'budget',
        prompt: (current) =>
          ui.text({
            label: 'Budget',
            placeholder: 'None',
            defaultValue: current ?? '',
            hint: 'The most the key may spend each billing period, in dollars, from $1 to $100,000. Leave empty for no budget.',
            validate: budgetProblem,
          }),
        fallback: () => '',
      })

      const cents = budgetCents(budget)
      const body: RequestBody<'/model-gateway/keys', 'post'> = {
        name,
        access_level: accessLevel,
        ...(cents === null ? {} : { budget_cents: cents }),
      }

      return ui.spin('Creating key...', async () => {
        const { data } = await client.POST('/model-gateway/keys', { body })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created key.')
        }

        return ModelGatewayKeyModel.fromResource(sameResource(data.data), data.included)
      })
    })

    // Before `respond`, which ends a JSON run. The key exists by now, so a failed write is a
    // warning: failing would hide the only copy of the key from a person.
    const saved = savesEnv ? await saveToEnv(key.key) : null

    if (this.jsonEnabled()) {
      if (saved?.problem !== undefined) {
        writeWarningJson(saved.problem)
      }

      if (saved?.path === undefined && flags['show-sensitive'] !== true) {
        writeWarningJson(
          'The key is masked and cannot be fetched again. Pass --show-sensitive or --save-env when creating a key to keep it.',
        )
      }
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
      { label: 'Budget', value: budgetLabel(key.budgetCents) },
    ])

    const result = saved ?? (await offerToSave(ui, key))

    if (result?.path !== undefined) {
      ui.success(`Saved as \`${VARIABLE}\` in \`${result.path}\`.`)
    } else {
      ui.warning('Save this key now. It will not be shown again.')
    }

    if (result?.problem !== undefined) {
      ui.warning(result.problem)
    }

    ui.info(
      `Give an environment the key as \`${VARIABLE}\` with \`${cloud()} environment:update --model-gateway-key-id=${key.id}\`.`,
    )
  }
}

type Saved = { path?: string; problem?: string }

/**
 * Without `--save-env`, a person in a project is asked, since this is the only time the key can be
 * saved. Not for an internal key, which this machine can't use, and not where no env file exists,
 * since nothing says the key belongs there. Replacing a saved key defaults to no: the old one is
 * lost for good.
 */
async function offerToSave(ui: Ui, key: ModelGatewayKey): Promise<Saved | null> {
  if (key.accessLevel !== 'external' || key.key === null) {
    return null
  }

  const root = process.cwd()
  const project = await detectProject(root)
  const target = await envVariableTarget(root, project, VARIABLE)

  if (target === null) {
    return null
  }

  const save = await ui.confirm(
    target.isSet
      ? { label: `Replace \`${VARIABLE}\` in \`${target.file}\`?`, defaultValue: false }
      : { label: `Save the key to \`${target.file}\`?`, defaultValue: true },
  )

  return save ? saveToEnv(key.key) : null
}

async function saveToEnv(value: string | null): Promise<Saved> {
  if (value === null) {
    return { problem: 'Laravel Cloud did not send the key, so it was not saved.' }
  }

  const root = process.cwd()

  try {
    const written = await writeEnvVariable(root, await detectProject(root), VARIABLE, value)
    const path = relative(root, written)
    const { isIgnored } = await import('../../core/git.js')

    return (await isIgnored(written)) === false
      ? { path, problem: `\`${path}\` is not ignored by Git, so the key could be committed.` }
      : { path }
  } catch (error) {
    return {
      problem: `Could not save the key: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
