import { Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { BUCKET_COLUMNS, fetchBuckets } from '../../core/resolve-bucket.js'
import { announceOrganization } from '../../core/resolvers.js'
import { BucketModel } from '../../models/bucket.js'

export default class BucketList extends CloudCommand {
  static override description = 'List object storage buckets'

  static override examples = [
    '<%= config.bin %> bucket:list',
    '<%= config.bin %> bucket:list --visibility=public --json',
  ]

  static override flags = {
    type: Flags.string({ description: 'Filter by type' }),
    status: Flags.string({ description: 'Filter by status' }),
    visibility: Flags.string({ description: 'Filter by visibility' }),
  }

  static override jsonModel = BucketModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(BucketList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Object Storage Buckets')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    // Buckets belong to the organisation rather than an application, so it is named up front.
    await announceOrganization(context)

    const items = await ui.spin('Fetching buckets...', () =>
      fetchBuckets(context, {
        type: flags.type,
        status: flags.status,
        visibility: flags.visibility,
      }),
    )

    this.emitJsonAndExit(items)

    if (items.length === 0) {
      ui.warning('No buckets found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: BUCKET_COLUMNS.headers,
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Bucket' }),
      rows: items.map((item) => [item.id, ...BUCKET_COLUMNS.row(item)]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const item = items[chosen]

      if (item !== undefined) {
        await this.config.runCommand('bucket:get', [item.id])
      }
    }
  }
}
