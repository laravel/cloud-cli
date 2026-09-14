import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveBucket } from '../../core/resolve-bucket.js'
import { BucketModel } from '../../models/bucket.js'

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

    const client = await this.client(ui)

    ui.intro('Bucket Details')

    const bucket = await resolveBucket({ client, ui, interactive: this.isInteractive }, args.bucket)

    this.emitJsonAndExit(bucket)

    ui.dataList([
      ['ID', bucket.id],
      ['Name', bucket.name],
      ['Type', bucket.type],
      ['Status', bucket.status],
      ['Visibility', bucket.visibility],
      ['Jurisdiction', bucket.jurisdiction],
      ['Endpoint', bucket.endpoint ?? '—'],
      ['URL', bucket.url ?? '—'],
      ['Created At', bucket.createdAt ?? '—'],
    ])
    ui.outro()
  }
}
