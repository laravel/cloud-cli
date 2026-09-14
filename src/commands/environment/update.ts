import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { selectCache, selectDatabase, selectWebsocketApplication } from '../../core/attachments.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type UpdateBody = components['schemas']['UpdateEnvironmentRequest']

type Field = {
  key: keyof UpdateBody
  label: string
  flag?: string
  /** Writes the answer into the request; `body[field.key]` cannot be typed through a union key. */
  write: (body: UpdateBody, value: string) => void
  was: (environment: Environment) => string | null
  ask: (
    context: ResolverContext,
    environment: Environment,
    current: string | undefined,
    fail: (message: string) => never,
  ) => Promise<string>
}

const FIELDS: readonly Field[] = [
  {
    key: 'branch',
    write: (body, value) => {
      body.branch = value
    },
    label: 'Branch',
    was: (environment) => environment.branch,
    ask: ({ ui }, environment, current) =>
      ui.text({ label: 'Branch', defaultValue: current ?? environment.branch ?? '' }),
  },
  {
    key: 'build_command',
    write: (body, value) => {
      body.build_command = value
    },
    label: 'Build command',
    flag: 'build-command',
    was: (environment) => environment.buildCommand,
    ask: ({ ui }, environment, current) =>
      ui.textarea({
        label: 'Build command',
        defaultValue: current ?? environment.buildCommand ?? '',
      }),
  },
  {
    key: 'deploy_command',
    write: (body, value) => {
      body.deploy_command = value
    },
    label: 'Deploy command',
    flag: 'deploy-command',
    was: (environment) => environment.deployCommand,
    ask: ({ ui }, environment, current) =>
      ui.textarea({
        label: 'Deploy command',
        defaultValue: current ?? environment.deployCommand ?? '',
      }),
  },
  // The three attachments. Each is a picker over another resource family, and an environment that
  // already has one can also detach — which is what sending an empty string does.
  {
    key: 'database_schema_id',
    write: (body, value) => {
      body.database_schema_id = value
    },
    label: 'Database',
    flag: 'database-id',
    was: (environment) => environment.databaseSchemaId,
    ask: (context, environment, current, fail) =>
      selectDatabase(context, current, environment.databaseSchemaId, fail),
  },
  {
    key: 'cache_id',
    write: (body, value) => {
      body.cache_id = value
    },
    label: 'Cache',
    flag: 'cache-id',
    was: (environment) => environment.cacheId,
    ask: (context, environment, current, fail) =>
      selectCache(context, current, environment.cacheId, fail),
  },
  {
    key: 'websocket_application_id',
    write: (body, value) => {
      body.websocket_application_id = value
    },
    // `ucfirst` on the whole phrase, as the PHP's default field label does it.
    label: 'Websocket application',
    flag: 'websocket-application-id',
    was: (environment) => environment.websocketApplicationId,
    ask: (context, environment, current, fail) =>
      selectWebsocketApplication(context, current, environment.websocketApplicationId, fail),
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
    'database-id': Flags.string({ description: 'Database ID to attach (empty string to detach)' }),
    'cache-id': Flags.string({ description: 'Cache ID to attach (empty string to detach)' }),
    'websocket-application-id': Flags.string({
      description: 'WebSocket application ID to attach (empty string to detach)',
    }),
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

    const context = { client, ui, interactive: this.isInteractive }
    const environment = await resolveEnvironment(context, args.environment)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag ?? field.key.replaceAll('_', '-')]

      if (typeof passed === 'string') {
        this.reportChange(ui, field.label, field.was(environment), passed)
      }
    }

    await this.confirmUpdate(ui, 'environment', fromFlags)

    const updated = await form.submit(async () => {
      const body: UpdateBody = {}

      for (const field of changing) {
        const value = await form.field<string>(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) =>
            field.ask(context, environment, current, (message) => this.failAndExit(message)),
        })

        field.write(body, value)
      }

      return ui.spin('Updating environment...', () => this.update(client, ui, environment.id, body))
    })

    this.emitJsonAndExit(updated)

    ui.success(`Environment updated: ${updated.name}`)
    ui.outro()
  }

  protected async update(
    client: CloudClient,
    ui: Ui,
    id: string,
    body: UpdateBody,
  ): Promise<Environment> {
    await client.PATCH('/environments/{environment}', {
      params: { path: { environment: id } },
      body,
    })

    return resolveEnvironment({ client, ui, interactive: false }, id, { announce: false })
  }
}
