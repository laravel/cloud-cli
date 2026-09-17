import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveBucket, resolveBucketKey } from '../../core/resolve-bucket.js'
import { BucketKeyModel } from '../../models/bucket-key.js'

export default class BucketKeyUpdate extends CloudCommand {
  static override description = 'Update a bucket key'

  static override args = {
    bucket: Args.string({ description: 'The bucket ID or name' }),
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> bucket-key:update',
    '<%= config.bin %> bucket-key:update assets deploy --name=ci',
  ]

  static override flags = {
    name: Flags.string({ description: 'Key name' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = BucketKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BucketKeyUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Update Bucket Key')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags, args })

    const bucket = await resolveBucket(context, args.bucket)
    const key = await resolveBucketKey(context, bucket, args.key)

    if (typeof flags.name === 'string') {
      this.reportChange(ui, 'Access key name', key.name, flags.name)
    }

    // One field, so there is no multiselect to stand in for a deliberate choice.
    await this.confirmUpdate(ui, 'bucket key', typeof flags.name === 'string')

    const updated = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? key.name, required: true }),
      })

      await ui.spin('Updating bucket key...', () =>
        client.PATCH('/bucket-keys/{filesystemKey}', {
          params: { path: { filesystemKey: key.id } },
          body: { name },
        }),
      )

      // Outside the spinner above: the resolver mounts one of its own, and two live views fight
      // over the same lines.
      return resolveBucketKey({ client, ui, interactive: false }, bucket, key.id)
    })

    this.emitJsonAndExit(updated)

    ui.success(`Bucket key \`${updated.name}\` updated.`)
  }
}
