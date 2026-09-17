import { Args, Flags } from '@oclif/core'
import type { BucketVisibility, RequestBody } from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveBucket } from '../../core/resolve-bucket.js'
import { BucketModel } from '../../models/bucket.js'
import type { Bucket } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

const VISIBILITY = [
  { value: 'private', label: 'Private' },
  { value: 'public', label: 'Public' },
]

type Field = {
  key: 'name' | 'visibility'
  label: string
  was: (bucket: Bucket) => string
  ask: (ui: Ui, bucket: Bucket, current: string | undefined) => Promise<string>
}

const FIELDS: readonly Field[] = [
  {
    key: 'name',
    label: 'Name',
    was: (bucket) => bucket.name,
    ask: (ui, bucket, current) =>
      ui.text({ label: 'Name', defaultValue: current ?? bucket.name, required: true }),
  },
  {
    key: 'visibility',
    label: 'Visibility',
    was: (bucket) => bucket.visibility,
    ask: (ui, bucket, current) =>
      ui.select({
        label: 'Visibility',
        options: VISIBILITY,
        defaultValue: current ?? bucket.visibility,
      }),
  },
]

type Body = RequestBody<'/buckets/{filesystem}', 'patch'>

const VISIBILITIES: BucketVisibility[] = ['private', 'public']

export default class BucketUpdate extends CloudCommand {
  static override description = 'Update an object storage bucket'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> bucket:update',
    '<%= config.bin %> bucket:update assets --visibility=public',
  ]

  static override flags = {
    name: Flags.string({ description: 'Bucket name' }),
    visibility: Flags.string({ description: 'Visibility (private or public)' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = BucketModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating Bucket')

    const client = await this.client(ui)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const bucket = await resolveBucket({ client, ui, interactive: this.isInteractive }, args.bucket)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.key]

      if (typeof passed === 'string') {
        this.reportChange(ui, field.label, field.was(bucket), passed)
      }
    }

    await this.confirmUpdate(ui, 'bucket', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        const value = await form.field<string>(field.key, {
          prompt: (current) => field.ask(ui, bucket, current),
        })

        if (field.key === 'name') {
          body.name = value

          continue
        }

        const visibility = oneOf(VISIBILITIES, value)

        if (visibility === undefined) {
          this.failAndExit(`Unknown visibility [${value}]. Use one of: ${VISIBILITIES.join(', ')}.`)
        }

        body.visibility = visibility
      }

      await ui.spin('Updating bucket...', () =>
        client.PATCH('/buckets/{filesystem}', {
          params: { path: { filesystem: bucket.id } },
          body,
        }),
      )

      // Outside the spinner above: the resolver mounts one of its own, and two live views fight
      // over the same lines.
      return resolveBucket({ client, ui, interactive: false }, bucket.id, { announce: false })
    })

    this.emitJsonAndExit(updated)

    ui.success(`Bucket \`${updated.name}\` updated.`)
  }
}
