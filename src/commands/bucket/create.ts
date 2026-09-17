import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { sameResource } from '../../api/jsonapi.js'
import type { components } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { BucketModel } from '../../models/bucket.js'
import type { Bucket } from '../../models/types.js'

type StoreFilesystem = components['schemas']['StoreFilesystemRequest']

const VISIBILITY = [
  { value: 'private', label: 'Private' },
  { value: 'public', label: 'Public' },
]

const PERMISSIONS = [
  { value: 'read_only', label: 'Read only' },
  { value: 'read_write', label: 'Read and write' },
]

export default class BucketCreate extends CloudCommand {
  static override description = 'Create an object storage bucket'

  static override examples = [
    '<%= config.bin %> bucket:create',
    '<%= config.bin %> bucket:create --name=assets --visibility=public',
  ]

  static override flags = {
    name: Flags.string({ description: 'Bucket name' }),
    region: Flags.string({ description: 'Region' }),
    visibility: Flags.string({ description: 'Visibility (private or public)' }),
    jurisdiction: Flags.string({ description: 'Jurisdiction (eu or default)' }),
    'key-name': Flags.string({ description: 'Key name (required for S3 compatible buckets)' }),
    'key-permission': Flags.string({ description: 'Key permission (read_only or read_write)' }),
    'allowed-origins': Flags.string({ description: 'Allowed origins (comma-separated list)' }),
  }

  static override jsonModel = BucketModel

  async run(): Promise<void> {
    const { flags } = await this.parse(BucketCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Creating Bucket')

    const client = await this.client(ui)

    const form = this.form(ui, { flags })

    const bucket = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Bucket name',
            defaultValue: current ?? '',
            required: true,
            validate: (value) =>
              value.length < 3 ? 'Name must be at least 3 characters' : undefined,
          }),
      })

      const visibility = await form.field<string>('visibility', {
        prompt: (current) =>
          ui.select({
            label: 'Visibility',
            options: VISIBILITY,
            defaultValue: current ?? 'private',
          }),
        fallback: () => 'private',
      })

      // Asked as a yes/no, stored as the jurisdiction the API wants.
      const jurisdiction = await form.field<string>('jurisdiction', {
        prompt: async (current) =>
          (await ui.confirm({
            label: 'Do you want to store data in the EU?',
            defaultValue: current === 'eu',
          }))
            ? 'eu'
            : 'default',
        fallback: () => 'default',
      })

      const keyName = await form.field<string>('key_name', {
        prompt: (current) =>
          ui.text({
            label: 'Access key name',
            defaultValue: current ?? '',
            required: true,
            validate: (value) => {
              if (value.length < 3) {
                return 'Name must be at least 3 characters'
              }

              return value.length > 40 ? 'Name must be less than 40 characters' : undefined
            },
          }),
      })

      const keyPermission = await form.field<string>('key_permission', {
        prompt: (current) =>
          ui.select({
            label: 'Access key permission',
            options: PERMISSIONS,
            defaultValue: current ?? 'read_write',
          }),
      })

      const allowedOrigins = await form.field<string>('allowed_origins', {
        prompt: (current) =>
          ui.text({
            label: 'Allowed origins',
            defaultValue: current ?? '',
            hint: 'Comma-separated list of origins',
          }),
      })

      return ui.spin('Creating bucket...', () =>
        this.createBucket(client, {
          name,
          visibility,
          jurisdiction,
          key_name: keyName,
          key_permission: keyPermission,
          ...(allowedOrigins === '' ? {} : { allowed_origins: allowedOrigins.split(',') }),
        } as StoreFilesystem),
      )
    })

    this.emitJsonAndExit(bucket)

    ui.success(`Bucket \`${bucket.name}\` created.`)
  }

  protected async createBucket(client: CloudClient, body: StoreFilesystem): Promise<Bucket> {
    const { data } = await client.POST('/buckets', { body })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created bucket.')
    }

    return BucketModel.fromResource(sameResource(data.data))
  }
}
