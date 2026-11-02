import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { fetchBucketKey, resolveBucket, resolveBucketKey } from '../../core/resolve-bucket.js'
import { BucketKeyModel } from '../../models/bucket-key.js'
import { mask } from '@laravel/baton/core'
import { timestamp } from '../../core/format.js'

export default class BucketKeyGet extends CloudCommand {
  static override description = 'Get bucket key details'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = cli('bucket-key:get', 'bucket-key:get my-bucket my-key --json')

  static override jsonModel = BucketKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketKeyGet)
    const { ui, context } = await this.begin('Bucket Key Details', flags)

    const bucket = await resolveBucket(context, args.bucket)
    const resolved = await resolveBucketKey(context, bucket, args.key, { announce: false })

    // Resolving may only have listed it, and a listed key carries no secret access key.
    const key =
      (await ui.spin('Fetching key...', () => fetchBucketKey(context, resolved.id))) ?? resolved

    this.respond(key)

    ui.details([
      { label: 'Name', value: key.name },
      { label: 'ID', value: key.id },
      { label: 'Permission', value: key.permission },
      { label: 'Access Key ID', value: key.accessKeyId ?? '—' },
      {
        label: 'Secret Access Key',
        value: mask(key.secretAccessKey, this.parsedFlags?.['show-sensitive'] === true) ?? '—',
      },
      { label: 'Created At', value: timestamp(key.createdAt) },
    ])
  }
}
