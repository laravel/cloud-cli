import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveBucket } from '../../core/resolve-bucket.js'
import { BucketModel } from '../../models/bucket.js'
import { timestamp } from '../../core/format.js'

export default class BucketGet extends CloudCommand {
  static override description = 'Get object storage bucket details'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> bucket:get',
    '<%= config.bin %> bucket:get my-bucket --json',
  ]

  static override jsonModel = BucketModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Bucket Details')

    const client = await this.client(ui)

    const bucket = await resolveBucket(
      { client, ui, interactive: this.isInteractive },
      args.bucket,
      { announce: false },
    )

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
      ['Created At', timestamp(bucket.createdAt)],
    ])
  }
}
