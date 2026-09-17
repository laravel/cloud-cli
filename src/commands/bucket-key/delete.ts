import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveBucket, resolveBucketKey } from '../../core/resolve-bucket.js'

export default class BucketKeyDelete extends CloudCommand {
  static override description = 'Delete a bucket key'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> bucket-key:delete',
    '<%= config.bin %> bucket-key:delete my-bucket my-key --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketKeyDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete Bucket Key')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const bucket = await resolveBucket(context, args.bucket)
    const key = await resolveBucketKey(context, bucket, args.key)

    await this.destroy(
      ui,
      {
        confirm: `Delete bucket key \`${key.name}\`?`,
        spinner: 'Deleting key...',
        json: 'Bucket key deleted.',
        done: `Bucket key \`${key.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/bucket-keys/{filesystemKey}', {
          params: { path: { filesystemKey: key.id } },
        })
      },
    )
  }
}
