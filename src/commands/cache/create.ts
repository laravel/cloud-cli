import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { fetchCacheTypes } from '../../core/cache-types.js'
import { defaultRegion } from '../../core/default-region.js'
import { fetchRegions } from '../../core/regions.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { CacheModel } from '../../models/cache.js'
import type { Cache } from '../../models/types.js'

type StoreCache = components['schemas']['StoreCacheRequest']

/** Only this type has an eviction policy to choose. */
const VALKEY = 'laravel_valkey'

const EVICTION_POLICIES = [
  { value: 'allkeys-lru', label: 'All keys LRU' },
  { value: 'noeviction', label: 'No eviction' },
  { value: 'volatile-lru', label: 'Volatile LRU' },
  { value: 'allkeys-random', label: 'All keys random' },
  { value: 'volatile-random', label: 'Volatile random' },
  { value: 'volatile-ttl', label: 'Volatile TTL' },
  { value: 'allkeys-lfu', label: 'All keys LFU' },
  { value: 'volatile-lfu', label: 'Volatile LFU' },
]

const asBoolean = (raw: string): boolean => raw === 'true' || raw === '1'

export default class CacheCreate extends CloudCommand {
  static override description = 'Create a new cache'

  static override examples = [
    '<%= config.bin %> cache:create',
    '<%= config.bin %> cache:create --name=main --type=laravel_valkey --size=1gb',
  ]

  static override flags = {
    name: Flags.string({ description: 'Cache name' }),
    type: Flags.string({ description: 'Cache type' }),
    region: Flags.string({ description: 'Cache region' }),
    size: Flags.string({ description: 'Cache size' }),
    'auto-upgrade-enabled': Flags.string({ description: 'Auto upgrade enabled' }),
    'is-public': Flags.string({ description: 'Is public' }),
    'eviction-policy': Flags.string({ description: 'Eviction policy' }),
  }

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Creating Cache')

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags })

    const cache = await form.submit(async () => {
      const types = await ui.spin('Fetching cache types...', () => fetchCacheTypes(context))

      const typeName = await form.field<string>('type', {
        prompt: (current) =>
          ui.select({
            label: 'Cache type',
            options: types.map((type) => ({ value: type.type, label: type.label })),
            defaultValue: current ?? '',
          }),
      })

      const type = types.find((candidate) => candidate.type === typeName)

      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Cache name',
            defaultValue: current ?? '',
            required: true,
            validate: (value) => {
              if (value.length < 3) {
                return 'Name must be at least 3 characters'
              }

              return value.length > 40 ? 'Name must be less than 40 characters' : undefined
            },
          }),
      })

      const regions = await ui.spin('Fetching regions...', () => fetchRegions(context))

      const region = await form.field<string>('region', {
        prompt: async (current) =>
          ui.select({
            label: 'Region',
            // Only where this type runs.
            options: regions.filter((candidate) => type?.regions.includes(candidate.value) ?? true),
            defaultValue: current ?? (await defaultRegion(context)),
          }),
        fallback: () => defaultRegion(context),
      })

      const size = await form.field<string>('size', {
        prompt: (current) =>
          ui.select({
            label: 'Size',
            options: type?.sizes ?? [],
            defaultValue: current ?? '',
          }),
      })

      const autoUpgrade =
        type?.supportsAutoUpgrade === true
          ? await form.field<boolean>('auto_upgrade_enabled', {
              prompt: (current) =>
                ui.confirm({ label: 'Enable auto upgrade?', defaultValue: current ?? true }),
              parse: asBoolean,
            })
          : false

      const isPublic = await form.field<boolean>('is_public', {
        prompt: (current) =>
          ui.confirm({ label: 'Make cache public?', defaultValue: current ?? false }),
        parse: asBoolean,
      })

      const evictionPolicy =
        typeName === VALKEY
          ? await form.field<string>('eviction_policy', {
              prompt: (current) =>
                ui.select({
                  label: 'Eviction policy',
                  options: EVICTION_POLICIES,
                  defaultValue: current ?? 'allkeys-lru',
                }),
            })
          : undefined

      return ui.spin('Creating cache...', () =>
        this.createCache(client, {
          type: typeName,
          name,
          region,
          size,
          auto_upgrade_enabled: autoUpgrade,
          is_public: isPublic,
          ...(evictionPolicy === undefined ? {} : { eviction_policy: evictionPolicy }),
        } as StoreCache),
      )
    })

    this.emitJsonAndExit(cache)

    ui.success(`Cache created: ${cache.name}`)
    ui.outro()
  }

  protected async createCache(client: CloudClient, body: StoreCache): Promise<Cache> {
    const { data } = await client.POST('/caches', { body })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created cache.')
    }

    return CacheModel.fromResource(data.data)
  }
}
