import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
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
import { defaultRegion } from '../../core/default-region.js'
import { fetchRegions } from '../../core/regions.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli, booleanFlag, isTrue } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { CacheModel } from '../../models/cache.js'
import type { Cache } from '../../models/types.js'
import { cloud } from '../../core/laravel-cli.js'

type StoreCache = components['schemas']['StoreCacheRequest']

export default class CacheCreate extends CloudCommand {
  static override description = 'Create a new cache'

  static override examples = cli(
    'cache:create',
    'cache:create --name=main --type=laravel_valkey --size=1gb',
  )

  static override flags = {
    name: Flags.string({ description: 'Cache name' }),
    type: Flags.string({ description: `Cache type (see ${cloud()} cache:types)` }),
    region: Flags.string({ description: `Cache region (see ${cloud()} region:list)` }),
    size: Flags.string({ description: `Cache size (see ${cloud()} cache:types)` }),
    'auto-upgrade-enabled': booleanFlag({
      description: 'Move to the next size automatically when storage or bandwidth runs out',
    }),
    'is-public': booleanFlag({
      description: 'Enable a public endpoint, so the cache is reachable from outside Laravel Cloud',
    }),
    'eviction-policy': Flags.string({
      description: `Eviction policy (${EVICTION_POLICIES.map((policy) => policy.value).join(', ')})`,
    }),
    'scale-to-zero': Flags.string({
      description: 'Minutes of inactivity before the cache sleeps, or false to keep it awake',
    }),
    'cluster-id': Flags.string({
      description: `Dedicated cluster ID to create the cache on (see ${cloud()} dedicated-cluster:list)`,
    }),
  }

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheCreate)
    const { ui, client, context } = await this.begin('Create Cache', flags)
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
            validate: validateCacheName,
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

      // Not asked where the type has no auto upgrade, but a flag that asks for it is still sent:
      // replacing `true` with `false` would create a cache that is not what was asked for, and
      // the API's 422 says why it cannot be.
      const autoUpgrade =
        type?.supportsAutoUpgrade === true
          ? await form.field<boolean>('auto_upgrade_enabled', {
              prompt: (current) =>
                ui.confirm({ label: 'Enable auto upgrade?', defaultValue: current ?? true }),
              parse: isTrue,
            })
          : isTrue(form.declare('auto_upgrade_enabled'))

      const isPublic = await form.field<boolean>('is_public', {
        prompt: (current) =>
          ui.confirm({ label: 'Make cache public?', defaultValue: current ?? false }),
        parse: isTrue,
      })

      // Asked where `/caches/types` says the type has the setting. A flag for one it lacks is still
      // sent rather than refused: Cloud answers with a 422 naming the field, and declaring it
      // reports that once instead of reopening a prompt no answer can satisfy.
      const evictionPolicy =
        type?.supportsEvictionPolicy === true
          ? await form.field<string>('eviction_policy', {
              prompt: (current) =>
                ui.select({
                  label: 'Eviction policy',
                  options: EVICTION_POLICIES,
                  defaultValue: current ?? 'allkeys-lru',
                }),
              fallback: () => 'allkeys-lru',
            })
          : form.declare('eviction_policy')

      // Asked, never defaulted: with nobody to answer, nothing is sent and Cloud's default applies.
      const sleepAfter =
        offersScaleToZero(type, size) && context.interactive
          ? await form.field<number | null>('uses_hibernation', {
              flag: 'scale-to-zero',
              prompt: (current) => askScaleToZero(ui, current ?? null),
              parse: scaleToZeroFromFlag,
            })
          : minutesFromFlag(form.declare('uses_hibernation', { flag: 'scale-to-zero' }))

      const clusterId = form.declare('cluster_id', { flag: 'cluster-id' })

      return ui.spin('Creating cache...', () =>
        this.createCache(client, {
          type: typeName,
          name,
          region,
          // Checked against what this type offers rather than against the spec's enum, which is
          // every size that has ever existed. An unknown `--type` is the API's to refuse, and it
          // leaves nothing here to check against.
          size: type === undefined ? size : requireSize(type.sizes, size),
          auto_upgrade_enabled: autoUpgrade,
          is_public: isPublic,
          ...(evictionPolicy === undefined ? {} : { eviction_policy: evictionPolicy }),
          ...(sleepAfter === undefined ? {} : scaleToZeroBody(sleepAfter)),
          ...(clusterId === undefined || clusterId === '' ? {} : { cluster_id: clusterId }),
        } as StoreCache),
      )
    })

    this.respond(cache)

    ui.success(`Cache \`${cache.name}\` created.`)
  }

  protected async createCache(client: CloudClient, body: StoreCache): Promise<Cache> {
    const { data } = await client.POST('/caches', { body })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created cache.')
    }

    return CacheModel.fromResource(data.data)
  }
}

/** A declared flag carries a raw string or nothing at all; `undefined` sends neither field. */
const minutesFromFlag = (raw: string | undefined): number | null | undefined =>
  raw === undefined ? undefined : scaleToZeroFromFlag(raw)
