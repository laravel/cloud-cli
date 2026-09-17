import { Args, Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import type { BucketKeyPermission } from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveBucket } from '../../core/resolve-bucket.js'
import { mask } from '../../core/sensitive.js'
import { BucketKeyModel } from '../../models/bucket-key.js'

const PERMISSIONS: { value: BucketKeyPermission; label: string }[] = [
  { value: 'read_only', label: 'Read only' },
  { value: 'read_write', label: 'Read and write' },
]

export default class BucketKeyCreate extends CloudCommand {
  static override description = 'Create a bucket key'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> bucket-key:create',
    '<%= config.bin %> bucket-key:create assets --name=deploy --permission=read_write',
  ]

  static override flags = {
    name: Flags.string({ description: 'Key name' }),
    permission: Flags.string({ description: 'Permission (read_only or read_write)' }),
  }

  static override jsonModel = BucketKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketKeyCreate)

    this.parsedFlags = flags

    const ui = await this.ui()
    const reveal = flags['show-sensitive'] === true

    ui.intro('Create Bucket Key')

    const client = await this.client(ui)

    const form = this.form(ui, { flags, args })

    const bucket = await resolveBucket({ client, ui, interactive: this.isInteractive }, args.bucket)

    const key = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Access key name', defaultValue: current ?? '', required: true }),
      })

      const permission = await form.field<string>('permission', {
        prompt: (current) =>
          ui.select({
            label: 'Access key permission',
            options: PERMISSIONS,
            defaultValue: current ?? 'read_write',
          }),
      })

      const chosen = oneOf(
        PERMISSIONS.map((option) => option.value),
        permission,
      )

      if (chosen === undefined) {
        this.failAndExit(
          `Unknown permission [${permission}]. Use one of: ${PERMISSIONS.map((option) => option.value).join(', ')}.`,
        )
      }

      return ui.spin('Creating bucket key...', async () => {
        const { data } = await client.POST('/buckets/{filesystem}/keys', {
          params: { path: { filesystem: bucket.id } },
          body: { name, permission: chosen },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created key.')
        }

        return BucketKeyModel.fromResource(sameResource(data.data))
      })
    })

    this.emitJsonAndExit(key)

    ui.success(`Bucket key \`${key.name}\` created.`)

    // The only time the secret access key is ever shown; the API does not return it again.
    ui.dataList([
      ['ID', key.id],
      ['Access Key ID', key.accessKeyId ?? '—'],
      ['Secret Access Key', mask(key.secretAccessKey, reveal) ?? '—'],
    ])
  }
}
