import { Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { BUCKET_COLUMNS, fetchBuckets } from '../../core/resolve-bucket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { BucketModel } from '../../models/bucket.js'
import {
  filesystemStatusValues,
  filesystemTypeValues,
  filesystemVisibilityValues,
} from '../../api/schema.js'

export default class BucketList extends CloudCommand {
  static override description = 'List object storage buckets'

  static override examples = cli('bucket:list', 'bucket:list --visibility=public --json')

  static override flags = {
    ...listFlags,
    type: Flags.string({ description: `Filter by type (${filesystemTypeValues.join(', ')})` }),
    status: Flags.string({
      description: `Filter by status (${filesystemStatusValues.join(', ')})`,
    }),
    visibility: Flags.string({
      description: `Filter by visibility (${filesystemVisibilityValues.join(', ')})`,
    }),
  }

  static override jsonModel = BucketModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(BucketList)
    const { ui, context } = await this.begin('Buckets', flags)

    // Buckets belong to the organization rather than an application, so it is named up front.
    await announceOrganization(context)

    const filters = { type: flags.type, status: flags.status, visibility: flags.visibility }

    await this.browse(ui, (page) => fetchBuckets(context, filters, page), {
      label: 'Bucket',
      fetching: 'Fetching buckets...',
      empty: 'No buckets found.',
      id: (item) => item.id,
      columns: BUCKET_COLUMNS,
      opens: 'bucket:get',
    })
  }
}
