import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { VariablesInsertMethod } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import type { Form } from '@laravel/baton/core'
import { pipedInput } from '../../core/piped-input.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { Environment } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { CloudError } from '../../core/errors.js'

type Action = 'append' | 'set' | 'delete'

const ACTIONS: Action[] = ['append', 'set', 'delete']

const DESCRIPTIONS: Record<Action, string> = {
  append: 'Add without checking for duplicates',
  set: 'Check for duplicates and update existing variables',
  delete: 'Remove existing variables by key',
}

export default class EnvironmentVariables extends CloudCommand {
  static override description = 'Add, update or delete environment variables'

  static override aliases = ['env:variables', 'env:vars', 'environment:vars']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:variables',
    'environment:variables --action=set --key=APP_ENV --value=production',
    'environment:variables --action=set --key=STRIPE_SECRET < secret.txt',
    'environment:variables --action=delete --key=OLD_KEY,OTHER_KEY',
  )

  static override flags = {
    action: Flags.string({
      description:
        'append adds without checking for duplicates, set replaces existing keys, delete removes them',
    }),
    key: Flags.string({ description: 'Variable key, or a comma-separated list when deleting' }),
    value: Flags.string({ description: 'Variable value (may also be piped to STDIN)' }),
    'value-stdin': Flags.boolean({
      description: 'Wait for the value on STDIN, however long the writer takes (e.g. `op read`)',
      exclusive: ['value'],
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentVariables)
    const { ui, client, context } = await this.begin('Update Environment Variables', flags)

    // Piped in rather than typed, so the value never lands in shell history or the process list.
    // A delete takes no value, so it doesn't wait on a pipe nobody may be writing to.
    if (flags.action !== 'delete') {
      flags.value ??= await pipedInput('value-stdin', flags['value-stdin'])
    }

    const form = this.form(ui, { flags, args })

    const environment = await resolveEnvironment(context, args.environment)

    // Read back after the loop, since a rejected attempt can be corrected into a different one.
    let action: Action | undefined

    await form.submit(async () => {
      action = await this.action(ui, form)

      if (action === 'delete') {
        await this.remove(ui, client, form, environment, flags.key)

        return
      }

      const method: VariablesInsertMethod = action

      // A key on the command line answers the question, as it does headless.
      const variables =
        this.isInteractive && flags.key === undefined
          ? await this.collect(ui, form, environment)
          : [
              {
                key: flags.key ?? '',
                value:
                  flags.value ??
                  (this.isInteractive
                    ? await ui.password({ label: `Value for \`${flags.key}\``, required: true })
                    : ''),
              },
            ]

      await ui.spin(
        method === 'append' ? 'Appending variables...' : 'Setting variables...',
        async () => {
          await client.POST('/environments/{environment}/variables', {
            params: { path: { environment: environment.id } },
            body: { method, variables },
          })
        },
      )
    })

    const message =
      action === 'delete' ? 'Environment variables deleted' : 'Environment variables updated'

    this.respond(message)

    // The stop is the human line's, not the payload's: `message` is what `--json` emits and that
    // string is contract.
    ui.success(`${message}.`)
  }

  private async action(ui: Ui, form: Form): Promise<Action> {
    const chosen = await form.field<string>('action', {
      prompt: (current) =>
        ui.select({
          label: 'Action',
          options: ACTIONS.map((value) => ({
            value,
            label: value.charAt(0).toUpperCase() + value.slice(1),
          })),
          defaultValue: current ?? 'set',
          info: (option) => DESCRIPTIONS[option?.value as Action] ?? '',
        }),
    })

    if (!ACTIONS.includes(chosen as Action)) {
      throw new CloudError('Invalid action, must be either `append`, `set` or `delete`')
    }

    return chosen as Action
  }

  private async remove(
    ui: Ui,
    client: CloudClient,
    form: Form,
    environment: Environment,
    key: string | undefined,
  ): Promise<void> {
    const keys =
      this.isInteractive && key === undefined
        ? await this.keysToDelete(ui, environment)
        : (form.declare('key') ?? '')
            .split(',')
            .map((key) => key.trim())
            .filter((key) => key !== '')

    if (keys.length === 0) {
      throw new CloudError('No variable keys given. Pass --key=NAME, or a comma-separated list.')
    }

    await this.confirmDestructive(
      ui,
      `Delete ${keys.map((key) => `\`${key}\``).join(', ')} from \`${environment.name}\`?`,
    )

    await ui.spin('Deleting variables...', async () => {
      await client.POST('/environments/{environment}/variables/delete', {
        params: { path: { environment: environment.id } },
        body: { keys },
      })
    })
  }

  private async keysToDelete(ui: Ui, environment: Environment): Promise<string[]> {
    const existing = environment.environmentVariables
      .map((variable) => variable.key)
      .filter((key) => key !== '')

    if (existing.length === 0) {
      throw new CloudError('No variables found for this environment.')
    }

    return [
      ...(await ui.multiselect({
        label: 'Variables to delete',
        options: existing.map((key) => ({ value: key, label: key })),
        required: true,
      })),
    ]
  }

  /** One at a time until someone says stop, so a whole `.env` can go in without leaving the CLI. */
  private async collect(
    ui: Ui,
    form: Form,
    environment: Environment,
  ): Promise<{ key: string; value: string }[]> {
    const reveal = this.parsedFlags?.['show-sensitive'] === true
    const variables: { key: string; value: string }[] = []

    for (let index = 0; ; index += 1) {
      const key = await form.field<string>(`variables.${index}.key`, {
        prompt: (current) => ui.text({ label: 'Key', required: true, defaultValue: current ?? '' }),
      })

      const existing =
        environment.environmentVariables.find((variable) => variable.key === key)?.value ?? ''

      // Changing one variable should not mean retyping the one next to it.
      const keep =
        existing !== '' &&
        (await ui.confirm({ label: `Keep existing value for \`${key}\`?`, defaultValue: true }))

      const value = keep
        ? existing
        : await form.field<string>(`variables.${index}.value`, {
            sensitive: true,
            prompt: (current) =>
              reveal
                ? ui.text({ label: 'Value', required: true, defaultValue: current ?? '' })
                : ui.password({ label: 'Value', required: true }),
          })

      variables.push({ key, value })

      const another = await ui.confirm({
        label: 'Add another variable?',
        yes: 'Yes, add another',
        no: 'No, done',
        defaultValue: false,
      })

      if (!another) {
        return variables
      }
    }
  }
}
