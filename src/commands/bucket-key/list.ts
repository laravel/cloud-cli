import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchBucketKeys, resolveBucket } from '../../core/resolve-bucket.js'
import { BucketKeyModel } from '../../models/bucket-key.js'
import { dateTime } from '../../core/format.js'

export default class BucketKeyList extends CloudCommand {
  static override description = 'List keys for an object storage bucket'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
  }

  static override examples = cli('bucket-key:list', 'bucket-key:list my-bucket --json')

  static override jsonModel = BucketKeyModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketKeyList)
    const { ui, context } = await this.begin('Bucket Keys', flags)
    const bucket = await resolveBucket(context, args.bucket)

    const keys = await ui.spin('Fetching keys...', () => fetchBucketKeys(context, bucket.id))

    this.emitJsonAndExit(keys)

    if (keys.length === 0) {
      ui.warning('No keys found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Permission', 'Created At'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Bucket key' }),
      rows: keys.map((key) => [key.id, key.name, key.permission, dateTime(key.createdAt) ?? '—']),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const key = keys[chosen]

      if (key !== undefined) {
        await this.config.runCommand('bucket-key:get', [bucket.id, key.id])
      }
    }
  }
}
