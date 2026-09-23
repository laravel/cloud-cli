import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchBucketKeys, resolveBucket } from '../../core/resolve-bucket.js'
import { allOf } from '../../core/listing.js'

export default class BucketDelete extends CloudCommand {
  static override description = 'Delete an object storage bucket'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = cli('bucket:delete', 'bucket:delete my-bucket --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketDelete)
    const { ui, client, context } = await this.begin('Delete Bucket', flags)

    const bucket = await resolveBucket(context, args.bucket)

    await this.confirmDestructive(ui, `Delete bucket \`${bucket.name}\` and keys?`)

    // The bucket cannot go while its keys exist, so they go first, one spinner each.
    const keys = await ui.spin('Fetching keys...', () =>
      allOf((page) => fetchBucketKeys(context, bucket.id, page), 'bucket keys'),
    )

    for (const key of keys) {
      await ui.spin(`Deleting bucket key \`${key.name}\`...`, async () => {
        await client.DELETE('/bucket-keys/{filesystemKey}', {
          params: { path: { filesystemKey: key.id } },
        })
      })
    }

    await ui.spin('Deleting bucket...', async () => {
      await client.DELETE('/buckets/{filesystem}', {
        params: { path: { filesystem: bucket.id } },
      })
    })

    this.emitJsonAndExit('Bucket deleted.')

    ui.success(`Bucket \`${bucket.name}\` deleted.`)
  }
}
