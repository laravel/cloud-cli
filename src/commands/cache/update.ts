import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveCache } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import type { Cache } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type UpdateCache = components['schemas']['UpdateCacheRequest']

const SIZES = [
  { value: '250mb', label: '250 MB' },
  { value: '1gb', label: '1 GB' },
  { value: '2.5gb', label: '2.5 GB' },
  { value: '5gb', label: '5 GB' },
  { value: '12gb', label: '12 GB' },
  { value: '50gb', label: '50 GB' },
  { value: '100gb', label: '100 GB' },
  { value: '500gb', label: '500 GB' },
]

type Field = {
  key: keyof UpdateCache
  label: string
  flag?: string
  was: (cache: Cache) => string
  ask: (ui: Ui, cache: Cache, current: unknown) => Promise<string | boolean>
}

const FIELDS: readonly Field[] = [
  {
    key: 'name',
    label: 'Name',
    was: (cache) => cache.name,
    ask: (ui, cache, current) =>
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
    ask: (ui, cache, current) =>
      ui.select({
        label: 'Size',
        options: SIZES,
        defaultValue: typeof current === 'string' ? current : cache.size,
      }),
  },
  {
    key: 'auto_upgrade_enabled',
    label: 'Auto upgrade enabled',
    flag: 'auto-upgrade-enabled',
    was: (cache) => (cache.autoUpgradeEnabled ? 'true' : 'false'),
    ask: (ui, cache, current) =>
      ui.confirm({
        label: 'Auto upgrade enabled?',
        defaultValue: typeof current === 'boolean' ? current : cache.autoUpgradeEnabled,
      }),
  },
  {
    key: 'is_public',
    label: 'Is public',
    flag: 'is-public',
    was: (cache) => (cache.isPublic ? 'true' : 'false'),
    ask: (ui, cache, current) =>
      ui.confirm({
        label: 'Public?',
        defaultValue: typeof current === 'boolean' ? current : cache.isPublic,
      }),
  },
]

export default class CacheUpdate extends CloudCommand {
  static override description = 'Update a cache'

  static override args = {
    cache: Args.string({ description: 'The cache ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> cache:update',
    '<%= config.bin %> cache:update --size=5gb',
  ]

  static override flags = {
    name: Flags.string({ description: 'Cache name' }),
    size: Flags.string({ description: 'Cache size' }),
    'auto-upgrade-enabled': Flags.string({ description: 'Enable auto upgrade' }),
    'is-public': Flags.string({ description: 'Whether cache is public' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = CacheModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Updating Cache')

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const cache = await resolveCache({ client, ui, interactive: this.isInteractive }, args.cache)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag ?? field.key.replaceAll('_', '-')]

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
          prompt: (current) => field.ask(ui, cache, current),
          parse: (raw) => (raw === 'true' || raw === 'false' ? raw === 'true' : raw),
        })
      }

      return ui.spin('Updating cache...', () =>
        this.update(client, ui, cache.id, body as UpdateCache),
      )
    })

    this.emitJsonAndExit(updated)

    ui.success(`Cache updated: ${updated.name}`)
    ui.outro()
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
