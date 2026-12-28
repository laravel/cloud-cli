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
import {
  DISK_NAME,
  selectBucketKeys,
  selectCache,
  selectModelGatewayKey,
  selectDatabase,
  selectWebsocketApplication,
} from '../../core/attachments.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { cli, booleanFlag, isTrue } from '@laravel/baton/oclif'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { MASK } from '@laravel/baton/core'
import { buildAddonList, EnvironmentModel, runsLaravel, runsPhp } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type Schemas = components['schemas']
type UpdateBody = Schemas['UpdateEnvironmentRequest']

type Value = string | number | boolean

type Hsts = NonNullable<UpdateBody['response_headers_hsts']>

/**
 * The API takes the three HSTS settings as one object, but each has its own flag; keyed by the
 * path a rejection names, so a 422 reopens only the one it means.
 */
type HstsKey = `response_headers_hsts.${keyof Hsts}`

type Field = {
  key: keyof UpdateBody | HstsKey
  label: string
  flag?: string
  /** A raw flag value, when the field takes something other than a string. */
  parse?: (raw: string) => Value
  /** Writes the answer into the request; `body[field.key]` cannot be typed through a union key. */
  write: (body: UpdateBody, value: Value, environment: Environment) => void
  was: (environment: Environment) => string | null
  ask: (
    context: ResolverContext,
    environment: Environment,
    current: Value | undefined,
    fail: (message: string) => never,
  ) => Promise<Value>
  /** Named in the change report and a headless failure, never quoted. */
  sensitive?: boolean
  /**
   * Whether the multiselect lists it for this environment; absent means always. A flag is sent
   * regardless, since the API, not our idea of the stack, decides what a setting does.
   */
  offered?: (environment: Environment) => boolean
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

/** What is in force, since a change to one setting resends the other two as they stand. */
function currentHsts(environment: Environment): Hsts {
  const hsts = networkSetting(environment, 'response_headers', 'hsts')
  const read = (key: keyof Hsts): unknown =>
    hsts !== null && typeof hsts === 'object' ? (hsts as Record<string, unknown>)[key] : undefined
  const maxAge = read('max_age')

  return {
    max_age: typeof maxAge === 'number' ? maxAge : null,
    include_subdomains: read('include_subdomains') === true,
    preload: read('preload') === true,
  }
}

function hsts<K extends keyof Hsts>(
  key: K,
  flag: string,
  label: string,
  spec: {
    parse: (raw: string) => Value
    toWire: (value: Value) => Hsts[K]
    ask: (ui: Ui, current: Hsts[K]) => Promise<Value>
  },
): Field {
  return {
    key: `response_headers_hsts.${key}`,
    flag,
    label,
    parse: spec.parse,
    write: (body, value, environment) => {
      body.response_headers_hsts = {
        ...(body.response_headers_hsts ?? currentHsts(environment)),
        [key]: spec.toWire(value),
      }
    },
    was: (environment) => {
      const current = currentHsts(environment)[key]

      return current === null ? null : String(current)
    },
    ask: ({ ui }, environment, current) =>
      spec.ask(ui, current === undefined ? currentHsts(environment)[key] : spec.toWire(current)),
  }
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
    parse: isTrue,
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
    was: (environment) => {
      const current = key === 'timeout' ? environment.timeout : environment.shutdownTimeout

      return current === null ? null : String(current)
    },
    ask: async ({ ui }, environment, current) => {
      const seeded =
        typeof current === 'number'
          ? current
          : ((key === 'timeout' ? environment.timeout : environment.shutdownTimeout) ?? undefined)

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

/**
 * Never listed on its own: the API wants it exactly when basic auth is on, so switching it on asks
 * for it, and the flag changes it while it stays on.
 */
const HTTP_BASIC_AUTH_PASSWORD: Field = {
  key: 'http_basic_auth_password',
  flag: 'http-basic-auth-password',
  label: 'HTTP basic auth password',
  sensitive: true,
  offered: () => false,
  write: (body, value) => {
    body.http_basic_auth_password = String(value)
  },
  was: () => null,
  ask: ({ ui }) =>
    ui.password({ label: 'HTTP basic auth password', hint: 'Visitors sign in as `admin`' }),
}

type BuildAddons = NonNullable<UpdateBody['build_addons']>

/**
 * `ffmpeg, valkey-glide:1.3.0` as the API takes it. A slug alone keeps the version installed (or
 * gets the newest), so only an add-on written with a version pins one. Each slug goes once, as it
 * was first written; which slugs and versions exist is the API's to say, by plan and language.
 */
function buildAddons(value: string): BuildAddons {
  const addons = new Map<string, BuildAddons[number]>()

  for (const entry of value.split(',')) {
    const [slug = '', version = ''] = entry.split(':', 2).map((part) => part.trim())

    if (slug === '' || addons.has(slug)) {
      continue
    }

    addons.set(slug, version === '' ? slug : { name: slug, version })
  }

  return [...addons.values()]
}

type FilesystemKeys = NonNullable<UpdateBody['filesystem_keys']>

const BUCKET_KEYS_FORMAT = 'Use KEY_ID:DISK, or KEY_ID:DISK:default for the default disk.'

function bucketKeys(value: string): FilesystemKeys {
  if (value.trim() === '') {
    return []
  }

  const keys = value.split(',').map((entry) => {
    const [id = '', disk = '', marker, ...rest] = entry.split(':').map((part) => part.trim())

    if (
      id === '' ||
      disk === '' ||
      rest.length > 0 ||
      (marker !== undefined && marker !== 'default')
    ) {
      throw new CloudError(`Invalid bucket key entry: ${entry}. ${BUCKET_KEYS_FORMAT}`, {
        code: 'invalid_usage',
      })
    }

    if (!DISK_NAME.test(disk)) {
      throw new CloudError(
        `Invalid disk name: ${disk}. Use up to 40 letters, numbers, spaces, dashes or underscores.`,
        { code: 'invalid_usage' },
      )
    }

    return { id, disk, is_default_disk: marker === 'default' }
  })

  if (keys.filter((key) => key.is_default_disk).length > 1) {
    throw new CloudError('Only one bucket can be the default disk.', { code: 'invalid_usage' })
  }

  return keys
}

/**
 * Named after the API field, so a rejection of `filesystem_keys.*` asks for the buckets again.
 * The list replaces whatever is attached, which `run` confirms.
 */
const BUCKETS: Field = {
  key: 'filesystem_keys',
  flag: 'bucket-keys',
  label: 'Buckets',
  write: (body, value) => {
    body.filesystem_keys = bucketKeys(String(value))
  },
  was: (environment) =>
    environment.bucketIds.length === 0 ? null : environment.bucketIds.join(', '),
  ask: (context, _environment, _current, fail) => selectBucketKeys(context, fail),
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
    was: (environment) => environment.color,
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
  {
    key: 'post_deploy_command',
    write: (body, value) => {
      body.post_deploy_command = String(value)
    },
    label: 'Post-deploy command',
    flag: 'post-deploy-command',
    was: (environment) => environment.postDeployCommand,
    ask: ({ ui }, environment, current) =>
      ui.textarea({
        label: 'Post-deploy command',
        defaultValue: typeof current === 'string' ? current : (environment.postDeployCommand ?? ''),
      }),
  },
  {
    key: 'start_command',
    flag: 'start-command',
    label: 'Start command',
    // Empty clears it, which the API is told with null.
    write: (body, value) => {
      body.start_command = value === '' ? null : String(value)
    },
    was: (environment) => environment.startCommand,
    ask: ({ ui }, environment, current) =>
      ui.text({
        label: 'Start command',
        defaultValue: typeof current === 'string' ? current : (environment.startCommand ?? ''),
        hint: 'Leave empty to clear',
      }),
  },
  {
    key: 'build_addons',
    flag: 'build-addons',
    label: 'Build add-ons',
    // The list replaces what is installed, so empty removes every add-on.
    write: (body, value) => {
      body.build_addons = buildAddons(String(value))
    },
    was: (environment) =>
      environment.buildAddons.length === 0 ? null : buildAddonList(environment),
    ask: ({ ui }, environment, current) =>
      ui.text({
        label: 'Build add-ons',
        defaultValue: typeof current === 'string' ? current : buildAddonList(environment),
        hint: 'Comma-separated slugs, such as `ffmpeg`, or `slug:version` to pin a version. Leave empty to remove them all',
      }),
  },
  {
    ...choice({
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
    offered: runsPhp,
  },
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
    ...toggle(
      'uses_octane',
      'uses-octane',
      'Octane',
      'Use Octane?',
      (environment) => environment.usesOctane,
    ),
    offered: runsLaravel,
  },
  {
    key: 'sleep_timeout',
    flag: 'sleep-timeout',
    label: 'Scale-to-zero timeout',
    parse: integerFrom('sleep-timeout'),
    write: (body, value) => {
      body.sleep_timeout = Number(value)
    },
    // Not on the environment resource, so there is nothing to report or open on.
    was: () => null,
    ask: async ({ ui }, _environment, current) => {
      const seeded = typeof current === 'number' ? current : undefined

      return (
        (await ui.number({
          label: 'Minutes of inactivity before scaling to zero',
          ...(seeded === undefined ? {} : { defaultValue: seeded }),
          min: 1,
          max: 60,
          required: true,
        })) ??
        seeded ??
        1
      )
    },
  },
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
  toggle(
    'uses_read_only_build_token',
    'read-only-build-token',
    'Read-only build token',
    'Clone the repository with a read-only token during builds?',
    (environment) => environment.usesReadOnlyBuildToken,
  ),
  toggle(
    'uses_http_basic_auth',
    'http-basic-auth',
    'HTTP basic auth',
    'Require HTTP basic auth?',
    (environment) => environment.usesHttpBasicAuth,
  ),
  HTTP_BASIC_AUTH_PASSWORD,
  toggle(
    'uses_vanity_domain',
    'vanity-domain',
    'Vanity domain',
    'Use a vanity domain?',
    (environment) => environment.usesVanityDomain,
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
    (environment) => environment.usesPurgeEdgeCacheOnDeploy,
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
  hsts('max_age', 'hsts-max-age', 'HSTS max age', {
    parse: integerFrom('hsts-max-age'),
    toWire: (value) => Number(value),
    ask: async (ui, current) =>
      (await ui.number({
        label: 'HSTS max age (seconds)',
        hint: 'How long browsers remember to reach the site over HTTPS only',
        ...(current === null ? {} : { defaultValue: current }),
        min: 0,
        required: true,
      })) ??
      current ??
      0,
  }),
  hsts('include_subdomains', 'hsts-include-subdomains', 'HSTS include subdomains', {
    parse: isTrue,
    toWire: (value) => value === true,
    ask: (ui, current) =>
      ui.confirm({ label: 'Apply HSTS to subdomains too?', defaultValue: current }),
  }),
  hsts('preload', 'hsts-preload', 'HSTS preload', {
    parse: isTrue,
    toWire: (value) => value === true,
    ask: (ui, current) => ui.confirm({ label: 'Allow HSTS preloading?', defaultValue: current }),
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
  // Only an environment on a dedicated cluster can assume a role of its own.
  {
    key: 'aws_role_arn',
    flag: 'aws-role-arn',
    label: 'AWS role ARN',
    // Empty removes the role, which the API is told with null.
    write: (body, value) => {
      body.aws_role_arn = value === '' ? null : String(value)
    },
    was: (environment) => environment.awsRoleArn,
    ask: ({ ui }, environment, current) =>
      ui.text({
        label: 'AWS role ARN',
        defaultValue: typeof current === 'string' ? current : (environment.awsRoleArn ?? ''),
        hint: 'Leave empty to remove the role',
      }),
    offered: (environment) => environment.clusterId !== null,
  },
  {
    key: 'model_gateway_key_id',
    write: (body, value) => {
      body.model_gateway_key_id = String(value)
    },
    label: 'Model gateway key',
    flag: 'model-gateway-key-id',
    was: (environment) => environment.modelGatewayKeyId,
    ask: (context, environment, current, fail) =>
      selectModelGatewayKey(
        context,
        typeof current === 'string' ? current : undefined,
        environment.modelGatewayKeyId,
        fail,
      ),
  },
  BUCKETS,
]

const trueOrFalse = (description: string) => booleanFlag({ description })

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
    'environment:update production --bucket-keys=flsk-1:local:default,flsk-2:public --force',
  )

  static override flags = {
    name: Flags.string({ description: 'Environment name' }),
    slug: Flags.string({ description: 'Environment slug' }),
    color: Flags.string({ description: `Color (${listed(COLORS.map((c) => c.value))})` }),
    branch: Flags.string({ description: 'Git branch' }),
    'build-command': Flags.string({ description: 'Commands run to build the application' }),
    'deploy-command': Flags.string({
      description: 'Commands run after the build, while the environment is deployed',
    }),
    'post-deploy-command': Flags.string({
      description: 'Commands run after the deployment goes live',
    }),
    'php-version': Flags.string({ description: 'PHP version, such as 8.4' }),
    'node-version': Flags.string({
      description: `Node version (${listed(NODE_VERSIONS.map((v) => v.value))})`,
    }),
    'start-command': Flags.string({
      description: 'Start command for applications that are not PHP (empty string to clear)',
    }),
    'build-addons': Flags.string({
      description:
        'Build add-ons to install, as comma-separated slugs such as ffmpeg, or slug:version (valkey-glide:1.3.0) to pin a version. A slug alone keeps its version. Replaces the installed add-ons; empty string to remove them all',
    }),
    'uses-octane': trueOrFalse('Serve the application with Octane'),
    'sleep-timeout': Flags.string({
      description: 'Minutes of inactivity before scaling to zero (1-60)',
    }),
    timeout: Flags.string({ description: 'Seconds to wait for the application to respond' }),
    'shutdown-timeout': Flags.string({
      description: 'Seconds the previous deployment keeps serving after a new one goes live',
    }),
    'wake-up-interval': Flags.string({
      description: 'Minutes between wake-ups while scaled to zero, or false to stop waking',
    }),
    'push-to-deploy': trueOrFalse('Deploy automatically when the branch is pushed to'),
    'deploy-hook': trueOrFalse(
      'Enable a URL that starts a deployment when it receives a POST request',
    ),
    'read-only-build-token': trueOrFalse(
      'Clone the repository with a read-only token during builds (GitHub repositories only)',
    ),
    'http-basic-auth': trueOrFalse(
      'Require visitors to sign in as `admin` with --http-basic-auth-password',
    ),
    'http-basic-auth-password': Flags.string({
      description: 'HTTP basic auth password; required when turning basic auth on',
    }),
    'vanity-domain': trueOrFalse('Serve the environment on its free Laravel Cloud domain'),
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
    'hsts-max-age': Flags.string({
      description: 'Seconds browsers remember to reach the site over HTTPS only (HSTS max-age)',
    }),
    'hsts-include-subdomains': trueOrFalse('Apply HSTS to subdomains too'),
    'hsts-preload': trueOrFalse('Allow HSTS preloading'),
    'path-blocking': trueOrFalse('Block common vulnerability paths at the edge'),
    'browser-integrity-check': trueOrFalse('Enable the browser integrity check'),
    'database-id': Flags.string({ description: 'Database ID to attach (empty string to detach)' }),
    'cache-id': Flags.string({ description: 'Cache ID to attach (empty string to detach)' }),
    'websocket-application-id': Flags.string({
      description: 'WebSocket application ID to attach (empty string to detach)',
    }),
    'aws-role-arn': Flags.string({
      description:
        'IAM role ARN the application assumes, on a dedicated cluster with bring your own IAM role (empty string to remove)',
    }),
    'bucket-keys': Flags.string({
      description:
        'Bucket keys to attach as comma-separated KEY_ID:DISK entries, with :default on at most one (flsk-1:local:default,flsk-2:public). Replaces every attached bucket; empty string to detach all',
    }),
    'model-gateway-key-id': Flags.string({
      description:
        'Model gateway key ID to attach, exposed as LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY from the next deployment (empty string to detach)',
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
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
      FIELDS.filter(
        (field) => field.offered?.(environment) !== false || given[flagFor(field)] !== undefined,
      ),
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[flagFor(field)]

      if (typeof passed === 'string') {
        ui.change(
          field.label,
          field.sensitive === true ? null : field.was(environment),
          field.sensitive === true ? MASK : passed,
        )
      }
    }

    // Replacing attached buckets is confirmed on its own terms, which stands in for this one.
    const replacesBuckets = environment.bucketIds.length > 0 && changing.includes(BUCKETS)

    if (!replacesBuckets) {
      await this.confirmUpdate(ui, 'environment', fromFlags)
    }

    let bucketsConfirmed = false

    const updated = await form.submit(async () => {
      const body: UpdateBody = {}

      const answer = async (field: Field): Promise<void> => {
        const value = await form.field<Value>(field.key, {
          flag: flagFor(field),
          prompt: (current) =>
            field.ask(context, environment, current, (message) => {
              throw new CloudError(message)
            }),
          ...(field.parse === undefined ? {} : { parse: field.parse }),
          ...(field.sensitive === true ? { sensitive: true } : {}),
        })

        field.write(body, value, environment)
      }

      for (const field of changing) {
        await answer(field)
      }

      if (body.uses_http_basic_auth === true && body.http_basic_auth_password === undefined) {
        await answer(HTTP_BASIC_AUTH_PASSWORD)
      }

      // Asked once the list is known, and once only: a 422 on another field runs this again.
      if (replacesBuckets && !bucketsConfirmed) {
        await this.confirmDestructive(
          ui,
          body.filesystem_keys?.length === 0
            ? `Detach every bucket from \`${environment.name}\`?`
            : `Replace the buckets attached to \`${environment.name}\`? Any attached bucket not listed will be detached.`,
        )
        bucketsConfirmed = true
      }

      return ui.spin('Updating environment...', () => this.update(client, ui, environment.id, body))
    })

    this.respond(updated)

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
