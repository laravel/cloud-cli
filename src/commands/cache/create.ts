import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import {
  EVICTION_POLICIES,
  fetchCacheTypes,
  requireSize,
  supportsEvictionPolicy,
  supportsScaleToZero,
} from '../../core/cache-types.js'
import {
  askScaleToZero,
  scaleToZeroBody,
  scaleToZeroFromFlag,
} from '../../core/cache-scale-to-zero.js'
import { defaultRegion } from '../../core/default-region.js'
import { fetchRegions } from '../../core/regions.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { CloudError } from '../../core/errors.js'
import { CacheModel } from '../../models/cache.js'
import type { Cache } from '../../models/types.js'
import { booleanFlag, isTrue } from '../../core/booleans.js'

type StoreCache = components['schemas']['StoreCacheRequest']

export default class CacheCreate extends CloudCommand {
  static override description = 'Create a new cache'

  static override examples = cli(
    'cache:create',
    'cache:create --name=main --type=laravel_valkey --size=1gb',
  )

  static override flags = {
    name: Flags.string({ description: 'Cache name' }),
    type: Flags.string({ description: 'Cache type (see cloud cache:types)' }),
    region: Flags.string({ description: 'Cache region (see cloud region:list)' }),
    size: Flags.string({ description: 'Cache size (see cloud cache:types)' }),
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

      // Which type has which setting is mirrored from Cloud's enums, so it decides what is
      // *asked* and nothing else. A flag for a setting we believe this type lacks is declared
      // rather than refused: a stale list would otherwise turn a setting the API accepts into an
      // error of ours, and Cloud answers a genuine one with a 422 naming the field.
      const evictionPolicy = supportsEvictionPolicy(typeName)
        ? await form.field<string>('eviction_policy', {
            prompt: (current) =>
              ui.select({
                label: 'Eviction policy',
                options: EVICTION_POLICIES,
                defaultValue: current ?? 'allkeys-lru',
              }),
          })
        : form.declare('eviction_policy')

      const sleepAfter = supportsScaleToZero(typeName)
        ? await form.field<number | null>('uses_hibernation', {
            flag: 'scale-to-zero',
            prompt: (current) => askScaleToZero(ui, current ?? null),
            parse: scaleToZeroFromFlag,
            fallback: () => null,
          })
        : minutesFromFlag(form.declare('uses_hibernation', { flag: 'scale-to-zero' }))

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
        } as StoreCache),
      )
    })

    this.emitJsonAndExit(cache)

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
