import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { oneOf } from '../../api/requests.js'
import type { components } from '../../api/schema.js'
import {
  cacheStrategyValues,
  contentTypeValues,
  environmentColorValues,
  frameValues,
  nodeVersionValues,
  phpVersionValues,
  robotsTagValues,
} from '../../api/schema.js'
import { selectCache, selectDatabase, selectWebsocketApplication } from '../../core/attachments.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { cli } from '../../core/examples.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { MASK } from '../../core/sensitive.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type Schemas = components['schemas']
type UpdateBody = Schemas['UpdateEnvironmentRequest']

type Value = string | number | boolean

type Field = {
  key: keyof UpdateBody
  label: string
  flag?: string
  /** A raw flag value, when the field takes something other than a string. */
  parse?: (raw: string) => Value
  /** Writes the answer into the request; `body[field.key]` cannot be typed through a union key. */
  write: (body: UpdateBody, value: Value) => void
  was: (environment: Environment) => string | null
  ask: (
    context: ResolverContext,
    environment: Environment,
    current: Value | undefined,
    fail: (message: string) => never,
  ) => Promise<Value>
  /** Named in the change report and a headless failure, never quoted. */
  sensitive?: boolean
}

type Option<T extends string> = { value: T; label: string }

/**
 * Each list comes from the spec's enum, since no endpoint serves them. The labels are the
 * dashboard's; one the table does not have yet shows the value itself.
 */
const options = <T extends string>(
  values: readonly T[],
  label: (value: T) => string,
): readonly Option<T>[] => values.map((value) => ({ value, label: label(value) }))

const capitalized = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1)

const COLORS = options(environmentColorValues, capitalized)

// The API's values carry a build revision (`8.4:1`) that nobody would type, so a flag takes the
// version alone as well. The resource reports only the major, which is what `was` compares with.
const PHP_VERSIONS = options(phpVersionValues, (value) => value.split(':')[0] ?? '')

const NODE_VERSIONS = options(nodeVersionValues, (value) => value)

const CACHE_STRATEGY_LABELS: Partial<Record<Schemas['CacheStrategy'], string>> = {
  bypass: 'Bypass cache',
}

const CACHE_STRATEGIES = options(
  cacheStrategyValues,
  (value) => CACHE_STRATEGY_LABELS[value] ?? capitalized(value),
)

const FRAME_LABELS: Partial<Record<Schemas['Frame'], string>> = {
  deny: 'DENY',
  sameorigin: 'SAMEORIGIN',
  all: 'Anywhere',
}

const FRAMES = options(frameValues, (value) => FRAME_LABELS[value] ?? value)

const CONTENT_TYPE_LABELS: Partial<Record<Schemas['ContentType'], string>> = { none: 'None' }

const CONTENT_TYPES = options(contentTypeValues, (value) => CONTENT_TYPE_LABELS[value] ?? value)

const ROBOTS_TAGS = options(robotsTagValues, (value) => value)

/** Minutes, when the wake-up interval is switched on and nothing says how often: the dashboard's. */
const DEFAULT_WAKE_UP_INTERVAL = 10

const flagFor = (field: Field): string => field.flag ?? field.key.replaceAll('_', '-')

/** `Color` reads as `color` mid-sentence; `PHP version` and `X-Frame-Options` stay as they are. */
const inSentence = (label: string): string =>
  /^[A-Z][a-z]/.test(label) && !label.includes('-')
    ? label[0]?.toLowerCase() + label.slice(1)
    : label

/** A value with a space in it reads as two in a comma-separated list. */
const listed = (values: readonly string[]): string =>
  values.map((value) => (value.includes(' ') ? `"${value}"` : value)).join(', ')

function booleanFrom(flag: string) {
  return (raw: string): boolean => {
    if (raw === 'true' || raw === '1') {
      return true
    }

    if (raw === 'false' || raw === '0') {
      return false
    }

    throw new CloudError(`--${flag} takes true or false, not "${raw}".`)
  }
}

// Only the shape is checked here; the range is the API's, and its message names the bounds.
function integerFrom(flag: string) {
  return (raw: string): number => {
    const value = Number(raw)

    if (raw.trim() === '' || !Number.isInteger(value)) {
      throw new CloudError(`--${flag} takes a whole number, not "${raw}".`)
    }

    return value
  }
}

/** The network settings arrive as the API serialized them, so a value is read by path. */
function networkSetting(environment: Environment, group: string, key: string): unknown {
  const settings = environment.networkSettings
  const section = Array.isArray(settings) ? undefined : settings[group]

  return section !== null && typeof section === 'object' && !Array.isArray(section)
    ? (section as Record<string, unknown>)[key]
    : undefined
}

const networkString = (environment: Environment, group: string, key: string): string | null => {
  const value = networkSetting(environment, group, key)

  return typeof value === 'string' ? value : null
}

const networkBoolean = (environment: Environment, group: string, key: string): boolean | null => {
  const value = networkSetting(environment, group, key)

  return typeof value === 'boolean' ? value : null
}

function toggle(
  key: {
    [K in keyof UpdateBody]-?: NonNullable<UpdateBody[K]> extends boolean ? K : never
  }[keyof UpdateBody],
  flag: string,
  label: string,
  question: string,
  was: (environment: Environment) => boolean | null,
): Field {
  return {
    key,
    flag,
    label,
    parse: booleanFrom(flag),
    write: (body, value) => {
      body[key] = value === true
    },
    was: (environment) => {
      const current = was(environment)

      return current === null ? null : String(current)
    },
    ask: ({ ui }, environment, current) =>
      ui.confirm({
        label: question,
        defaultValue: typeof current === 'boolean' ? current : (was(environment) ?? false),
      }),
  }
}

function choice<T extends string>(spec: {
  key: keyof UpdateBody
  flag: string
  label: string
  options: readonly Option<T>[]
  set: (body: UpdateBody, value: T) => void
  was: (environment: Environment) => string | null
  /** The value a flag spelling stands for, where there is more than one way to write it. */
  accept?: (raw: string) => string
}): Field {
  const values = spec.options.map((option) => option.value)

  return {
    key: spec.key,
    flag: spec.flag,
    label: spec.label,
    write: (body, value) => {
      const raw = String(value)
      const chosen = oneOf(values, spec.accept === undefined ? raw : spec.accept(raw))

      if (chosen === undefined) {
        throw new CloudError(
          `Unknown ${inSentence(spec.label)} [${raw}]. Use one of: ${listed(values)}.`,
        )
      }

      spec.set(body, chosen)
    },
    was: spec.was,
    ask: ({ ui }, environment, current) =>
      ui.select({
        label: spec.label,
        options: spec.options,
        defaultValue:
          typeof current === 'string' ? current : (spec.was(environment) ?? values[0] ?? ''),
      }),
  }
}

function seconds(
  key: 'timeout' | 'shutdown_timeout',
  flag: string,
  label: string,
  bounds: { min: number; max: number; hint: string },
): Field {
  return {
    key,
    flag,
    label,
    parse: integerFrom(flag),
    write: (body, value) => {
      body[key] = Number(value)
    },
    // Neither is on the public environment resource, so there is nothing to report or open on.
    was: () => null,
    ask: async ({ ui }, _environment, current) => {
      const seeded = typeof current === 'number' ? current : undefined

      return (
        (await ui.number({
          label: `${label} (seconds)`,
          hint: bounds.hint,
          ...(seeded === undefined ? {} : { defaultValue: seeded }),
          min: bounds.min,
          max: bounds.max,
          required: true,
        })) ??
        seeded ??
        bounds.min
      )
    },
  }
}

const FIELDS: readonly Field[] = [
  {
    key: 'name',
    write: (body, value) => {
      body.name = String(value)
    },
    label: 'Name',
    was: (environment) => environment.name,
    ask: ({ ui }, environment, current) =>
      ui.text({
        label: 'Name',
        defaultValue: typeof current === 'string' ? current : environment.name,
        required: true,
      }),
  },
  {
    key: 'slug',
    write: (body, value) => {
      body.slug = String(value)
    },
    label: 'Slug',
    was: (environment) => environment.slug,
    ask: ({ ui }, environment, current) =>
      ui.text({
        label: 'Slug',
        defaultValue: typeof current === 'string' ? current : environment.slug,
        required: true,
      }),
  },
  choice({
    key: 'color',
    flag: 'color',
    label: 'Color',
    options: COLORS,
    set: (body, value) => {
      body.color = value
    },
    // Not on the public resource.
    was: () => null,
  }),
  {
    key: 'branch',
    write: (body, value) => {
      body.branch = String(value)
    },
    label: 'Branch',
    was: (environment) => environment.branch,
    ask: ({ ui }, environment, current) =>
      ui.text({
        label: 'Branch',
        defaultValue: typeof current === 'string' ? current : (environment.branch ?? ''),
      }),
  },
  {
    key: 'build_command',
    write: (body, value) => {
      body.build_command = String(value)
    },
    label: 'Build command',
    flag: 'build-command',
    was: (environment) => environment.buildCommand,
    ask: ({ ui }, environment, current) =>
      ui.textarea({
        label: 'Build command',
        defaultValue: typeof current === 'string' ? current : (environment.buildCommand ?? ''),
      }),
  },
  {
    key: 'deploy_command',
    write: (body, value) => {
      body.deploy_command = String(value)
    },
    label: 'Deploy command',
    flag: 'deploy-command',
    was: (environment) => environment.deployCommand,
    ask: ({ ui }, environment, current) =>
      ui.textarea({
        label: 'Deploy command',
        defaultValue: typeof current === 'string' ? current : (environment.deployCommand ?? ''),
      }),
  },
  choice({
    key: 'php_version',
    flag: 'php-version',
    label: 'PHP version',
    options: PHP_VERSIONS,
    set: (body, value) => {
      body.php_version = value
    },
    accept: (raw) =>
      PHP_VERSIONS.find((option) => option.value.split(':')[0] === raw)?.value ?? raw,
    was: (environment) =>
      PHP_VERSIONS.find((option) => option.value.startsWith(`${environment.phpMajorVersion}:`))
        ?.value ?? null,
  }),
  choice({
    key: 'node_version',
    flag: 'node-version',
    label: 'Node version',
    options: NODE_VERSIONS,
    set: (body, value) => {
      body.node_version = value
    },
    was: (environment) => environment.nodeVersion,
  }),
  seconds('timeout', 'timeout', 'HTTP timeout', {
    min: 5,
    max: 60,
    hint: 'How long to wait for the application to respond (5-60)',
  }),
  seconds('shutdown_timeout', 'shutdown-timeout', 'Graceful shutdown timeout', {
    min: 1,
    max: 600,
    hint: 'How long the previous deployment keeps serving after a new one goes live (1-600)',
  }),
  {
    key: 'hibernation_wake_up_interval',
    flag: 'wake-up-interval',
    label: 'Wake-up interval',
    // `false` switches it off, which the API is told with null.
    parse: (raw) => (raw === 'false' || raw === '0' ? false : integerFrom('wake-up-interval')(raw)),
    write: (body, value) => {
      body.hibernation_wake_up_interval = value === false ? null : Number(value)
    },
    was: (environment) =>
      environment.hibernationWakeUpInterval === null
        ? 'false'
        : String(environment.hibernationWakeUpInterval),
    ask: async ({ ui }, environment, current) => {
      const inForce = environment.hibernationWakeUpInterval
      const on = await ui.confirm({
        label: 'Wake the application periodically while it is scaled to zero?',
        defaultValue: current === undefined ? inForce !== null : current !== false,
      })

      if (!on) {
        return false
      }

      const seeded = typeof current === 'number' ? current : (inForce ?? DEFAULT_WAKE_UP_INTERVAL)

      return (
        (await ui.number({
          label: 'Minutes between wake-ups',
          defaultValue: seeded,
          min: 1,
          max: 10_080,
        })) ?? seeded
      )
    },
  },
  toggle(
    'uses_push_to_deploy',
    'push-to-deploy',
    'Push to deploy',
    'Deploy on every push?',
    (environment) => environment.usesPushToDeploy,
  ),
  toggle(
    'uses_deploy_hook',
    'deploy-hook',
    'Deploy hook',
    'Enable the deploy hook?',
    (environment) => environment.usesDeployHook,
  ),
  // The resource carries the domain whether or not it is in use, so its presence says nothing.
  toggle(
    'uses_vanity_domain',
    'vanity-domain',
    'Vanity domain',
    'Use a vanity domain?',
    () => null,
  ),
  {
    key: 'nightwatch_token',
    flag: 'nightwatch-token',
    label: 'Nightwatch token',
    sensitive: true,
    // Empty removes it, which the API is told with null.
    write: (body, value) => {
      body.nightwatch_token = value === '' ? null : String(value)
    },
    was: () => null,
    ask: ({ ui }) =>
      ui.password({ label: 'Nightwatch token', hint: 'Leave empty to remove the token' }),
  },
  choice({
    key: 'cache_strategy',
    flag: 'cache-strategy',
    label: 'Edge cache strategy',
    options: CACHE_STRATEGIES,
    set: (body, value) => {
      body.cache_strategy = value
    },
    was: (environment) => networkString(environment, 'cache', 'strategy'),
  }),
  toggle(
    'uses_purge_edge_cache_on_deploy',
    'purge-edge-cache-on-deploy',
    'Purge edge cache on deploy',
    'Purge the edge cache on every deploy?',
    () => null,
  ),
  choice({
    key: 'response_headers_frame',
    flag: 'x-frame-options',
    label: 'X-Frame-Options',
    options: FRAMES,
    set: (body, value) => {
      body.response_headers_frame = value
    },
    was: (environment) => networkString(environment, 'response_headers', 'frame'),
  }),
  choice({
    key: 'response_headers_content_type',
    flag: 'x-content-type-options',
    label: 'X-Content-Type-Options',
    options: CONTENT_TYPES,
    set: (body, value) => {
      body.response_headers_content_type = value
    },
    was: (environment) => networkString(environment, 'response_headers', 'content_type'),
  }),
  choice({
    key: 'response_headers_robots_tag',
    flag: 'x-robots-tag',
    label: 'X-Robots-Tag',
    options: ROBOTS_TAGS,
    set: (body, value) => {
      body.response_headers_robots_tag = value
    },
    was: (environment) => networkString(environment, 'response_headers', 'robots_tag'),
  }),
  toggle(
    'firewall_block_path',
    'path-blocking',
    'Path blocking',
    'Block common vulnerability paths?',
    (environment) => networkBoolean(environment, 'firewall', 'block_path'),
  ),
  toggle(
    'firewall_browser_integrity_check',
    'browser-integrity-check',
    'Browser integrity check',
    'Enable the browser integrity check?',
    (environment) => networkBoolean(environment, 'firewall', 'browser_integrity_check'),
  ),
  // The three attachments. Each is a picker over another resource family, and an environment that
  // already has one can also detach — which is what sending an empty string does.
  {
    key: 'database_schema_id',
    write: (body, value) => {
      body.database_schema_id = String(value)
    },
    label: 'Database',
    flag: 'database-id',
    was: (environment) => environment.databaseSchemaId,
    ask: (context, environment, current, fail) =>
      selectDatabase(
        context,
        typeof current === 'string' ? current : undefined,
        environment.databaseSchemaId,
        fail,
      ),
  },
  {
    key: 'cache_id',
    write: (body, value) => {
      body.cache_id = String(value)
    },
    label: 'Cache',
    flag: 'cache-id',
    was: (environment) => environment.cacheId,
    ask: (context, environment, current, fail) =>
      selectCache(
        context,
        typeof current === 'string' ? current : undefined,
        environment.cacheId,
        fail,
      ),
  },
  {
    key: 'websocket_application_id',
    write: (body, value) => {
      body.websocket_application_id = String(value)
    },
    label: 'WebSocket application',
    flag: 'websocket-application-id',
    was: (environment) => environment.websocketApplicationId,
    ask: (context, environment, current, fail) =>
      selectWebsocketApplication(
        context,
        typeof current === 'string' ? current : undefined,
        environment.websocketApplicationId,
        fail,
      ),
  },
]

const trueOrFalse = (description: string) =>
  Flags.string({ description: `${description} (true or false)` })

export default class EnvironmentUpdate extends CloudCommand {
  static override description = 'Update an environment'

  static override aliases = ['env:update']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:update staging --branch=develop',
    'environment:update --build-command="npm ci && npm run build"',
    'environment:update production --php-version=8.4 --timeout=30',
  )

  static override flags = {
    name: Flags.string({ description: 'Environment name' }),
    slug: Flags.string({ description: 'Environment slug' }),
    color: Flags.string({ description: `Color (${listed(COLORS.map((c) => c.value))})` }),
    branch: Flags.string({ description: 'Git branch' }),
    'build-command': Flags.string({ description: 'Build command' }),
    'deploy-command': Flags.string({ description: 'Deploy command' }),
    'php-version': Flags.string({ description: 'PHP version, such as 8.4' }),
    'node-version': Flags.string({
      description: `Node version (${listed(NODE_VERSIONS.map((v) => v.value))})`,
    }),
    timeout: Flags.string({ description: 'Seconds to wait for the application to respond' }),
    'shutdown-timeout': Flags.string({
      description: 'Seconds the previous deployment keeps serving after a new one goes live',
    }),
    'wake-up-interval': Flags.string({
      description: 'Minutes between wake-ups while scaled to zero, or false to stop waking',
    }),
    'push-to-deploy': trueOrFalse('Deploy on every push'),
    'deploy-hook': trueOrFalse('Enable the deploy hook'),
    'vanity-domain': trueOrFalse('Use a vanity domain'),
    'nightwatch-token': Flags.string({ description: 'Nightwatch token (empty string to remove)' }),
    'cache-strategy': Flags.string({
      description: `Edge cache strategy (${listed(CACHE_STRATEGIES.map((s) => s.value))})`,
    }),
    'purge-edge-cache-on-deploy': trueOrFalse('Purge the edge cache on every deploy'),
    'x-frame-options': Flags.string({
      description: `X-Frame-Options header (${listed(FRAMES.map((f) => f.value))})`,
    }),
    'x-content-type-options': Flags.string({
      description: `X-Content-Type-Options header (${listed(CONTENT_TYPES.map((c) => c.value))})`,
    }),
    'x-robots-tag': Flags.string({
      description: `X-Robots-Tag header (${listed(ROBOTS_TAGS.map((r) => r.value))})`,
    }),
    'path-blocking': trueOrFalse('Block common vulnerability paths at the edge'),
    'browser-integrity-check': trueOrFalse('Enable the browser integrity check'),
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
    const { ui, client, context } = await this.begin('Update Environment', flags)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const environment = await resolveEnvironment(context, args.environment)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[flagFor(field)]

      if (typeof passed === 'string') {
        this.reportChange(
          ui,
          field.label,
          field.sensitive === true ? null : field.was(environment),
          field.sensitive === true ? MASK : passed,
        )
      }
    }

    await this.confirmUpdate(ui, 'environment', fromFlags)

    const updated = await form.submit(async () => {
      const body: UpdateBody = {}

      for (const field of changing) {
        const value = await form.field<Value>(field.key, {
          flag: flagFor(field),
          prompt: (current) =>
            field.ask(context, environment, current, (message) => this.failAndExit(message)),
          ...(field.parse === undefined ? {} : { parse: field.parse }),
          ...(field.sensitive === true ? { sensitive: true } : {}),
        })

        field.write(body, value)
      }

      return ui.spin('Updating environment...', () => this.update(client, ui, environment.id, body))
    })

    this.emitJsonAndExit(updated)

    ui.success(`Environment \`${updated.name}\` updated.`)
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
