import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type UpdateBody = components['schemas']['UpdateEnvironmentRequest']

type Field = {
  key: keyof UpdateBody
  label: string
  flag?: string
  was: (environment: Environment) => string | null
  ask: (ui: Ui, environment: Environment, current: string | undefined) => Promise<string>
}

const FIELDS: readonly Field[] = [
  {
    key: 'branch',
    label: 'Branch',
    was: (environment) => environment.branch,
    ask: (ui, environment, current) =>
      ui.text({ label: 'Branch', defaultValue: current ?? environment.branch ?? '' }),
  },
  {
    key: 'build_command',
    label: 'Build command',
    flag: 'build-command',
    was: (environment) => environment.buildCommand,
    ask: (ui, environment, current) =>
      ui.textarea({
        label: 'Build command',
        defaultValue: current ?? environment.buildCommand ?? '',
      }),
  },
  {
    key: 'deploy_command',
    label: 'Deploy command',
    flag: 'deploy-command',
    was: (environment) => environment.deployCommand,
    ask: (ui, environment, current) =>
      ui.textarea({
        label: 'Deploy command',
        defaultValue: current ?? environment.deployCommand ?? '',
      }),
  },
]

export default class EnvironmentUpdate extends CloudCommand {
  static override description = 'Update an environment'

  static override aliases = ['env:update']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> environment:update staging --branch=develop',
    '<%= config.bin %> environment:update --build-command="npm ci && npm run build"',
  ]

  static override flags = {
    branch: Flags.string({ description: 'Git branch' }),
    'build-command': Flags.string({ description: 'Build command' }),
    'deploy-command': Flags.string({ description: 'Deploy command' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating Environment')

    const client = await this.client(ui)
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const environment = await resolveEnvironment(
      { client, ui, interactive: this.isInteractive },
      args.environment,
    )

    const changing = await this.fieldsToChange(ui, given)

    for (const field of changing) {
      const passed = given[this.flagFor(field)]

      if (typeof passed === 'string') {
        ui.dataList([[field.label, [[`${field.was(environment) ?? '—'} →`, passed]]]])
      }
    }

    const updated = await form.submit(async () => {
      const body: Record<string, string> = {}

      for (const field of changing) {
        body[field.key] = await form.field(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) => field.ask(ui, environment, current),
        })
      }

      return ui.spin('Updating environment...', () => this.update(client, ui, environment.id, body))
    })

    this.emitJsonAndExit(updated)

    ui.success(`Environment updated: ${updated.name}`)
    ui.outro()
  }

  protected flagFor(field: Field): string {
    return field.flag ?? field.key.replaceAll('_', '-')
  }

  protected async fieldsToChange(ui: Ui, flags: Record<string, unknown>): Promise<Field[]> {
    const passed = FIELDS.filter((field) => flags[this.flagFor(field)])

    if (passed.length > 0) {
      return passed
    }

    if (!this.isInteractive) {
      this.failAndExit('No fields to update. Provide at least one option.')
    }

    const chosen = await ui.multiselect({
      label: 'What do you want to update?',
      options: FIELDS.map((field) => ({ value: field.key, label: field.label })),
    })

    if (chosen.length === 0) {
      this.failAndExit('No fields to update. Select at least one option.')
    }

    return FIELDS.filter((field) => chosen.includes(field.key))
  }

  protected async update(
    client: CloudClient,
    ui: Ui,
    id: string,
    body: Record<string, string>,
  ): Promise<Environment> {
    await client.PATCH('/environments/{environment}', {
      params: { path: { environment: id } },
      body: body as UpdateBody,
    })

    return resolveEnvironment({ client, ui, interactive: false }, id, { announce: false })
  }
}
