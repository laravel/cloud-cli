import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import type { Cache } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { EVICTION_POLICIES, VALKEY, fetchCacheTypes } from '../../core/cache-types.js'
import type { ResolverContext } from '../../core/resolvers.js'

type UpdateCache = components['schemas']['UpdateCacheRequest']

type Field = {
  key: keyof UpdateCache
  label: string
  flag?: string
  /** The cache types this setting exists on; absent means all of them. */
  types?: readonly string[]
  was: (cache: Cache) => string | null
  ask: (context: ResolverContext, cache: Cache, current: unknown) => Promise<string | boolean>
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
async function sizesFor(context: ResolverContext, cache: Cache) {
  const types = await context.ui.spin('Fetching cache types...', () => fetchCacheTypes(context))
  const sizes = types.find((type) => type.type === cache.type)?.sizes ?? []

  return sizes.some((size) => size.value === cache.size)
    ? sizes
    : [{ value: cache.size, label: `${cache.size} (current)` }, ...sizes]
}

const flagFor = (field: Field): string => field.flag ?? field.key.replaceAll('_', '-')

const FIELDS: readonly Field[] = [
  {
    key: 'name',
    label: 'Name',
    was: (cache) => cache.name,
    ask: ({ ui }, cache, current) =>
      ui.text({
        label: 'Name',
        defaultValue: typeof current === 'string' ? current : cache.name,
        required: true,
        validate: (value) => (value.length < 3 ? 'Name must be at least 3 characters' : undefined),
      }),
  },
  {
    key: 'size',
    label: 'Size',
    was: (cache) => cache.size,
    ask: async (context, cache, current) =>
      context.ui.select({
        label: 'Size',
        options: await sizesFor(context, cache),
        defaultValue: typeof current === 'string' ? current : cache.size,
      }),
  },
  {
    key: 'auto_upgrade_enabled',
    label: 'Auto upgrade enabled',
    flag: 'auto-upgrade-enabled',
    was: (cache) => (cache.autoUpgradeEnabled ? 'true' : 'false'),
    ask: ({ ui }, cache, current) =>
      ui.confirm({
        label: 'Enable auto upgrade?',
        defaultValue: typeof current === 'boolean' ? current : cache.autoUpgradeEnabled,
      }),
  },
  {
    key: 'is_public',
    label: 'Is public',
    flag: 'is-public',
    was: (cache) => (cache.isPublic ? 'true' : 'false'),
    ask: ({ ui }, cache, current) =>
      ui.confirm({
        label: 'Make cache public?',
        defaultValue: typeof current === 'boolean' ? current : cache.isPublic,
      }),
  },
  {
    key: 'eviction_policy',
    label: 'Eviction policy',
    flag: 'eviction-policy',
    types: [VALKEY],
    // `CacheResource` does not carry it, so there is no previous value to report — see API-NOTES.
    was: () => null,
    ask: ({ ui }, _cache, current) =>
      ui.select({
        label: 'Eviction policy',
        options: EVICTION_POLICIES,
        defaultValue: typeof current === 'string' ? current : 'allkeys-lru',
      }),
  },
]

export default class CacheUpdate extends CloudCommand {
  static override description = 'Update a cache'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = cli('cache:update', 'cache:update --size=5gb')

  static override flags = {
    name: Flags.string({ description: 'Cache name' }),
    size: Flags.string({ description: 'Cache size' }),
    'auto-upgrade-enabled': Flags.string({ description: 'Enable auto upgrade' }),
    'is-public': Flags.string({ description: 'Whether cache is public' }),
    'eviction-policy': Flags.string({ description: 'Eviction policy (Valkey only)' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheUpdate)
    const { ui, client, context } = await this.begin('Update Cache', flags)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const cache = await resolveCache(context, args.cache)
    const applies = (field: Field): boolean =>
      field.types === undefined || field.types.includes(cache.type)

    // Named outright rather than dropped: the API takes the field and ignores it, so a silent run
    // would report a change that never happened.
    const wrong = FIELDS.find((field) => !applies(field) && given[flagFor(field)] !== undefined)

    if (wrong !== undefined) {
      this.failAndExit(
        `--${flagFor(wrong)} applies only to ${(wrong.types ?? []).join(' or ')} caches, and ${cache.name} is a ${cache.type} cache.`,
      )
    }

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS.filter(applies),
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[flagFor(field)]

      if (typeof passed === 'string') {
        this.reportChange(ui, field.label, field.was(cache), passed)
      }
    }

    await this.confirmUpdate(ui, 'cache', fromFlags)

    const updated = await form.submit(async () => {
      const body: Record<string, string | boolean> = {}

      for (const field of changing) {
        body[field.key] = await form.field<string | boolean>(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) => field.ask(context, cache, current),
          parse: (raw) => (raw === 'true' || raw === 'false' ? raw === 'true' : raw),
        })
      }

      return ui.spin('Updating cache...', () =>
        this.update(client, ui, cache.id, body as UpdateCache),
      )
    })

    this.emitJsonAndExit(updated)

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
