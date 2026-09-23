import { Args, Flags } from '@oclif/core'
import type { BucketVisibility, RequestBody } from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { CORS_FLAGS, CORS_SETTINGS } from '../../core/bucket-cors.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { cli } from '../../core/examples.js'
import { resolveBucket } from '../../core/resolve-bucket.js'
import { BucketModel } from '../../models/bucket.js'
import type { Bucket } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

const VISIBILITY = [
  { value: 'private', label: 'Private' },
  { value: 'public', label: 'Public' },
]

type Body = RequestBody<'/buckets/{filesystem}', 'patch'>

type Field = {
  key: string
  flag?: string
  label: string
  was: (bucket: Bucket) => string | null
  ask: (ui: Ui, bucket: Bucket, current: string | undefined) => Promise<string>
  /** Writes the answer into the request; a CORS setting writes into `cors_settings`. */
  write: (body: Body, value: string) => void
}

const VISIBILITIES: BucketVisibility[] = ['private', 'public']

const FIELDS: readonly Field[] = [
  {
    key: 'name',
    label: 'Name',
    was: (bucket) => bucket.name,
    ask: (ui, bucket, current) =>
      ui.text({ label: 'Name', defaultValue: current ?? bucket.name, required: true }),
    write: (body, value) => {
      body.name = value
    },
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
    write: (body, value) => {
      const visibility = oneOf(VISIBILITIES, value)

      if (visibility === undefined) {
        throw new CloudError(
          `Unknown visibility [${value}]. Use one of: ${VISIBILITIES.join(', ')}.`,
        )
      }

      body.visibility = visibility
    },
  },
  ...CORS_SETTINGS.map((setting): Field => ({
    // Dotted, because that is how a 422 names it and the form matches on the API's name.
    key: `cors_settings.${setting.key}`,
    flag: setting.flag,
    label: `CORS ${setting.label.charAt(0).toLowerCase()}${setting.label.slice(1)}`,
    was: setting.was,
    ask: setting.ask,
    write: (body, value) => {
      body.cors_settings ??= {}
      setting.write(body.cors_settings, value)
    },
  })),
]

export default class BucketUpdate extends CloudCommand {
  static override description = 'Update an object storage bucket'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = cli(
    'bucket:update',
    'bucket:update assets --visibility=public',
    'bucket:update assets --allowed-origins=https://example.com --allowed-methods=GET,HEAD',
  )

  static override flags = {
    name: Flags.string({ description: 'Bucket name' }),
    visibility: Flags.string({ description: 'Visibility (private or public)' }),
    ...CORS_FLAGS,
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = BucketModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketUpdate)
    const { ui, client, context } = await this.begin('Update Bucket', flags)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const bucket = await resolveBucket(context, args.bucket)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag ?? field.key]

      if (typeof passed === 'string') {
        this.reportChange(ui, field.label, field.was(bucket), passed)
      }
    }

    await this.confirmUpdate(ui, 'bucket', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        const value = await form.field<string>(field.key, {
          ...(field.flag === undefined ? {} : { flag: field.flag }),
          prompt: (current) => field.ask(ui, bucket, current),
        })

        field.write(body, value)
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
