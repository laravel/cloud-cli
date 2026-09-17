import { Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { BUCKET_COLUMNS, fetchBuckets } from '../../core/resolve-bucket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { BucketModel } from '../../models/bucket.js'

export default class BucketList extends CloudCommand {
  static override description = 'List object storage buckets'

  static override examples = cli('bucket:list', 'bucket:list --visibility=public --json')

  static override flags = {
    type: Flags.string({ description: 'Filter by type' }),
    status: Flags.string({ description: 'Filter by status' }),
    visibility: Flags.string({ description: 'Filter by visibility' }),
  }

  static override jsonModel = BucketModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(BucketList)
    const { ui, context } = await this.begin('Buckets', flags)

    // Buckets belong to the organization rather than an application, so it is named up front.
    await announceOrganization(context)

    const items = await ui.spin('Fetching buckets...', () =>
      fetchBuckets(context, {
        type: flags.type,
        status: flags.status,
        visibility: flags.visibility,
      }),
    )

    await this.browse(ui, items, {
      label: 'Bucket',
      empty: 'No buckets found.',
      id: (item) => item.id,
      columns: BUCKET_COLUMNS,
      opens: 'bucket:get',
    })
  }
}
