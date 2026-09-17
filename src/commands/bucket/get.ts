import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveBucket } from '../../core/resolve-bucket.js'
import { BucketModel } from '../../models/bucket.js'
import { recordLines, timestamp } from '../../core/format.js'

export default class BucketGet extends CloudCommand {
  static override description = 'Get object storage bucket details'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = cli('bucket:get', 'bucket:get my-bucket --json')

  static override jsonModel = BucketModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketGet)
    const { ui, context } = await this.begin('Bucket Details', flags)

    const bucket = await resolveBucket(context, args.bucket, { announce: false })

    this.emitJsonAndExit(bucket)

    ui.dataList([
      ['Name', bucket.name],
      ['ID', bucket.id],
      ['Type', bucket.type],
      ['Status', bucket.status],
      ['Visibility', bucket.visibility],
      ['Jurisdiction', bucket.jurisdiction],
      ['Endpoint', bucket.endpoint ?? '—'],
      ['URL', bucket.url ?? '—'],
      [
        'CORS',
        Object.keys(bucket.corsSettings).length === 0 ? null : recordLines(bucket.corsSettings),
      ],
      ['Created At', timestamp(bucket.createdAt)],
    ])
  }
}
