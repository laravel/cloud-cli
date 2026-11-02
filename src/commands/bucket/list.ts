import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { BUCKET_COLUMNS, fetchBuckets } from '../../core/resolve-bucket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { BucketModel } from '../../models/bucket.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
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
    type: filterFlag('type', filesystemTypeValues),
    status: filterFlag('status', filesystemStatusValues),
    visibility: filterFlag('visibility', filesystemVisibilityValues),
  }

  static override jsonModel = BucketModel

  async run(): Promise<void> {
    const { flags } = await this.parse(BucketList)
    const { ui, context } = await this.begin('Buckets', flags)

    const filters = {
      type: filterValue('type', flags.type, filesystemTypeValues),
      status: filterValue('status', flags.status, filesystemStatusValues),
      visibility: filterValue('visibility', flags.visibility, filesystemVisibilityValues),
    }

    // Buckets belong to the organization rather than an application, so it is named up front.
    await announceOrganization(context)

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
