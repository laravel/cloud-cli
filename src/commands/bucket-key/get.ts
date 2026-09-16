import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchBucketKey, resolveBucket, resolveBucketKey } from '../../core/resolve-bucket.js'
import { BucketKeyModel } from '../../models/bucket-key.js'
import { mask } from '../../core/sensitive.js'
import { timestamp } from '../../core/format.js'

export default class BucketKeyGet extends CloudCommand {
  static override description = 'Get bucket key details'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> bucket-key:get',
    '<%= config.bin %> bucket-key:get my-bucket my-key --json',
  ]

  static override jsonModel = BucketKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketKeyGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Bucket Key Details')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const bucket = await resolveBucket(context, args.bucket)
    const resolved = await resolveBucketKey(context, bucket, args.key, { announce: false })

    // Resolving may only have listed it, and a listed key carries no secret access key.
    const key =
      (await ui.spin('Fetching key...', () => fetchBucketKey(context, resolved.id))) ?? resolved

    this.emitJsonAndExit(key)

    ui.dataList([
      ['Name', key.name],
      ['ID', key.id],
      ['Permission', key.permission],
      ['Access Key ID', key.accessKeyId ?? '—'],
      [
        'Secret Access Key',
        mask(key.secretAccessKey, this.parsedFlags?.['show-sensitive'] === true) ?? '—',
      ],
      ['Created At', timestamp(key.createdAt)],
    ])
  }
}
