import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { fetchBucketKeys, resolveBucket } from '../../core/resolve-bucket.js'
import { BucketKeyModel } from '../../models/bucket-key.js'
import { dateTime } from '../../core/format.js'

export default class BucketKeyList extends CloudCommand {
  static override description = 'List keys for an object storage bucket'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = cli('bucket-key:list', 'bucket-key:list my-bucket --json')

  static override flags = { ...listFlags }

  static override jsonModel = BucketKeyModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketKeyList)
    const { ui, context } = await this.begin('Bucket Keys', flags)
    const bucket = await resolveBucket(context, args.bucket)

    await this.browse(ui, (page) => fetchBucketKeys(context, bucket.id, page), {
      label: 'Bucket key',
      fetching: 'Fetching keys...',
      empty: 'No keys found.',
      id: (key) => key.id,
      columns: {
        headers: ['ID', 'Name', 'Permission', 'Created At'],
        row: (key) => [key.name, key.permission, dateTime(key.createdAt) ?? '—'],
      },
      opens: 'bucket-key:get',
      scope: [bucket.id],
    })
  }
}
