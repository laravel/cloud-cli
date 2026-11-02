import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveBucket } from '../../core/resolve-bucket.js'
import { BucketModel, jurisdictionLabel, locationHintLabel } from '../../models/bucket.js'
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

    this.respond(bucket)

    ui.details([
      { label: 'Name', value: bucket.name },
      { label: 'ID', value: bucket.id },
      { label: 'Type', value: bucket.type },
      { label: 'Status', value: bucket.status },
      { label: 'Visibility', value: bucket.visibility },
      { label: 'Jurisdiction', value: jurisdictionLabel(bucket.jurisdiction) },
      { label: 'Location Hint', value: locationHintLabel(bucket.locationHint) },
      { label: 'Endpoint', value: bucket.endpoint ?? '—' },
      { label: 'URL', value: bucket.url ?? '—' },
      {
        label: 'CORS',
        value:
          Object.keys(bucket.corsSettings).length === 0 ? null : recordLines(bucket.corsSettings),
      },
      { label: 'Created At', value: timestamp(bucket.createdAt) },
    ])
  }
}
