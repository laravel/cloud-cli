import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli, booleanFlag } from '@laravel/baton/oclif'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import type { Cache, CacheType } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import {
  EVICTION_POLICIES,
  fetchCacheTypes,
  offersScaleToZero,
  requireSize,
  validateCacheName,
} from '../../core/cache-types.js'
import {
  askScaleToZero,
  scaleToZeroBody,
  scaleToZeroFromFlag,
} from '../../core/cache-scale-to-zero.js'
import { memoize } from '../../core/memoize.js'
import { oneOf } from '../../api/requests.js'
import { CloudError } from '../../core/errors.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { cloud } from '../../core/laravel-cli.js'

type UpdateCache = components['schemas']['UpdateCacheRequest']

type Value = string | boolean | number | null

type Field = {
  key: keyof UpdateCache
  label: string
  flag?: string
  /** Whether this cache's type, per `/caches/types`, has the setting; absent means every type. */
  offered?: (type: CacheType | undefined) => boolean
  was: string | null
  ask: (current: unknown) => Promise<Value>
  /** A raw flag value, when the field takes something other than a string or a boolean. */
  parse?: (raw: string) => Value
  /**
   * Writes the answer into the request. One setting can be two fields, and a value off a flag is
   * checked here against what the API offers — which is why this may have to fetch.
   */
  write: (body: UpdateCache, value: Value) => void | Promise<void>
}

/**
 * What this cache may be resized to, from `/caches/types` rather than a list written here.
 *
 * A hard-coded one is how this broke: it held `250mb`, `1gb` and the rest, which are the retired
 * names — the current ones are per type, `valkey-flex-250mb` and friends — so every update was
 * rejected with "The selected size is invalid" while create, which reads the API, worked fine.
 *
 * The cache's own size is always allowed even when it is one of the retired ones, because the API
 * permits a no-op; it is added when the type no longer lists it.
 */
function sizesFor(cache: Cache, type: CacheType | undefined) {
  const sizes = type?.sizes ?? []

  return sizes.some((size) => size.value === cache.size)
    ? sizes
    : [
        { value: cache.size, label: `${cache.size} (current)`, supportsHibernation: false },
        ...sizes,
      ]
}

const POLICY_VALUES = EVICTION_POLICIES.map((policy) => policy.value)

const flagFor = (field: Field): string => field.flag ?? field.key.replaceAll('_', '-')

/** This cache's entry in `/caches/types`, fetched at most once and only when something needs it. */
const typeOf = (context: ResolverContext, cache: Cache) =>
  memoize(async () => {
    const types = await context.ui.spin('Fetching cache types...', () => fetchCacheTypes(context))

    return types.find((type) => type.type === cache.type)
  })

/**
 * The descriptors, closing over the cache and over one memoized fetch of its type.
 *
 * The type is asked for several times — to decide what is offered, to draw the size options, to
 * check the answer — and a resource must not be fetched twice to answer one question. It stays
 * lazy, so a run that only renames the cache never asks for it at all.
 */
function fieldsFor(
  context: ResolverContext,
  cache: Cache,
  type: () => Promise<CacheType | undefined>,
): Field[] {
  const { ui } = context
  const sizes = async () => sizesFor(cache, await type())

  return [
    {
      key: 'name',
      label: 'Name',
      was: cache.name,
      write: (body, value) => {
        body.name = String(value)
      },
      ask: (current) =>
        ui.text({
          label: 'Name',
          defaultValue: typeof current === 'string' ? current : cache.name,
          required: true,
          validate: validateCacheName,
        }),
    },
    {
      key: 'size',
      label: 'Size',
      was: cache.size,
      write: async (body, value) => {
        body.size = requireSize(await sizes(), String(value))
      },
      ask: async (current) =>
        ui.select({
          label: 'Size',
          options: await sizes(),
          defaultValue: typeof current === 'string' ? current : cache.size,
        }),
    },
    {
      key: 'auto_upgrade_enabled',
      label: 'Auto upgrade enabled',
      flag: 'auto-upgrade-enabled',
      was: cache.autoUpgradeEnabled ? 'true' : 'false',
      write: (body, value) => {
        body.auto_upgrade_enabled = value === true
      },
      ask: (current) =>
        ui.confirm({
          label: 'Enable auto upgrade?',
          defaultValue: typeof current === 'boolean' ? current : cache.autoUpgradeEnabled,
        }),
    },
    {
      key: 'is_public',
      label: 'Is public',
      flag: 'is-public',
      was: cache.isPublic ? 'true' : 'false',
      write: (body, value) => {
        body.is_public = value === true
      },
      ask: (current) =>
        ui.confirm({
          label: 'Make cache public?',
          defaultValue: typeof current === 'boolean' ? current : cache.isPublic,
        }),
    },
    {
      key: 'eviction_policy',
      label: 'Eviction policy',
      flag: 'eviction-policy',
      offered: (type) => type?.supportsEvictionPolicy === true,
      was: cache.evictionPolicy,
      write: (body, value) => {
        const policy = oneOf(POLICY_VALUES, String(value))

        if (policy === undefined) {
          throw new CloudError(
            `Unknown eviction policy [${String(value)}]. Use one of: ${POLICY_VALUES.join(', ')}.`,
          )
        }

        body.eviction_policy = policy
      },
      ask: (current) =>
        ui.select({
          label: 'Eviction policy',
          options: EVICTION_POLICIES,
          defaultValue:
            typeof current === 'string' ? current : (cache.evictionPolicy ?? 'allkeys-lru'),
        }),
    },
    {
      key: 'uses_hibernation',
      label: 'Scale to zero',
      flag: 'scale-to-zero',
      offered: (type) => offersScaleToZero(type, cache.size),
      was: cache.usesHibernation ? String(cache.hibernationTimeout ?? '') : 'false',
      parse: scaleToZeroFromFlag,
      ask: (current) =>
        askScaleToZero(ui, typeof current === 'number' ? current : cache.hibernationTimeout),
      // Both fields, always: the timeout is required when the switch is on and meaningless when it
      // is off, so sending one without the other is a 422 or a value left behind.
      write: (body, value) => {
        Object.assign(body, scaleToZeroBody(typeof value === 'number' ? value : null))
      },
    },
  ]
}

export default class CacheUpdate extends CloudCommand {
  static override description = 'Update a cache'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = cli('cache:update', 'cache:update --size=5gb')

  static override flags = {
    name: Flags.string({ description: 'Cache name' }),
    size: Flags.string({ description: `Cache size (see ${cloud()} cache:types)` }),
    'auto-upgrade-enabled': booleanFlag({
      description: 'Move to the next size automatically when storage or bandwidth runs out',
    }),
    'is-public': booleanFlag({
      description: 'Enable a public endpoint, so the cache is reachable from outside Laravel Cloud',
    }),
    'eviction-policy': Flags.string({
      description: `Eviction policy, where the type has one (${POLICY_VALUES.join(', ')})`,
    }),
    'scale-to-zero': Flags.string({
      description: `Minutes of inactivity before the cache sleeps, or false to keep it awake (see ${cloud()} cache:types)`,
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheUpdate)
    const { ui, client, context } = await this.begin('Update Cache', flags)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const cache = await resolveCache(context, args.cache)
    const type = typeOf(context, cache)
    const all = fieldsFor(context, cache, type)
    const applies = async (field: Field): Promise<boolean> =>
      field.offered === undefined || field.offered(await type())

    /**
     * What `/caches/types` says this type has decides what is *offered* and nothing else. A flag
     * names what it names, and Cloud has the final word on it.
     *
     * Unlike an instance, where the API drops a setting belonging to another type in silence, a
     * cache answers with a 422 naming the field. There is something to report, so there is no
     * reason to refuse it here first.
     */
    const offered = all.some((field) => given[flagFor(field)])
      ? all
      : await filterAsync(all, applies)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      offered,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[flagFor(field)]

      if (typeof passed === 'string') {
        ui.change(field.label, field.was, passed)
      }
    }

    await this.confirmUpdate(ui, 'cache', fromFlags)

    const updated = await form.submit(async () => {
      const body: UpdateCache = {}

      for (const field of changing) {
        // Declared rather than asked: re-answering cannot give a cache type a setting it does not
        // have, so the API's refusal is reported once instead of reopening the same prompt.
        if (!(await applies(field))) {
          const raw = form.declare(field.key, { flag: flagFor(field) })

          if (raw !== undefined) {
            await field.write(body, field.parse === undefined ? raw : field.parse(raw))
          }

          continue
        }

        const value = await form.field<Value>(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) => field.ask(current),
          parse:
            field.parse ?? ((raw) => (raw === 'true' || raw === 'false' ? raw === 'true' : raw)),
        })

        await field.write(body, value)
      }

      return ui.spin('Updating cache...', () => this.update(client, ui, cache.id, body))
    })

    this.respond(updated)

    ui.success(`Cache \`${updated.name}\` updated.`)
  }

  protected async update(
    client: CloudClient,
    ui: Ui,
    id: string,
    body: UpdateCache,
  ): Promise<Cache> {
    await client.PATCH('/caches/{cache}', { params: { path: { cache: id } }, body })

    return resolveCache({ client, ui, interactive: false }, id, { announce: false })
  }
}

async function filterAsync<T>(items: T[], keep: (item: T) => Promise<boolean>): Promise<T[]> {
  const kept: T[] = []

  for (const item of items) {
    if (await keep(item)) {
      kept.push(item)
    }
  }

  return kept
}
