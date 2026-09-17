import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { sameResource } from '../../api/jsonapi.js'
import type {
  BucketJurisdiction,
  BucketKeyPermission,
  BucketVisibility,
  RequestBody,
} from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { CloudError } from '../../core/errors.js'
import { BucketModel } from '../../models/bucket.js'
import type { Bucket } from '../../models/types.js'

type StoreFilesystem = RequestBody<'/buckets', 'post'>

const VISIBILITIES: BucketVisibility[] = ['private', 'public']

const VISIBILITY = [
  { value: 'private', label: 'Private' },
  { value: 'public', label: 'Public' },
]

const PERMISSIONS = [
  { value: 'read_only', label: 'Read only' },
  { value: 'read_write', label: 'Read and write' },
]

const KEY_PERMISSIONS: BucketKeyPermission[] = ['read_only', 'read_write']

/** The labels the dashboard gives them; `default` lets Cloud place the bucket. */
const JURISDICTIONS = [
  { value: 'default', label: 'Automatic' },
  { value: 'eu', label: 'European Union' },
  { value: 'us', label: 'United States' },
]

const JURISDICTION_VALUES: BucketJurisdiction[] = ['default', 'eu', 'us']

export default class BucketCreate extends CloudCommand {
  static override description = 'Create an object storage bucket'

  static override examples = cli('bucket:create', 'bucket:create --name=assets --visibility=public')

  static override flags = {
    name: Flags.string({ description: 'Bucket name' }),
    region: Flags.string({ description: 'Region' }),
    visibility: Flags.string({ description: 'Visibility (private or public)' }),
    jurisdiction: Flags.string({ description: 'Jurisdiction (default, eu, or us)' }),
    'key-name': Flags.string({ description: 'Key name (required for S3 compatible buckets)' }),
    'key-permission': Flags.string({ description: 'Key permission (read_only or read_write)' }),
    'allowed-origins': Flags.string({ description: 'Allowed origins (comma-separated list)' }),
  }

  static override jsonModel = BucketModel

  async run(): Promise<void> {
    const { flags } = await this.parse(BucketCreate)
    const { ui, client } = await this.begin('Create Bucket', flags)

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

      const jurisdiction = await form.field<string>('jurisdiction', {
        prompt: (current) =>
          ui.select({
            label: 'Jurisdiction',
            options: JURISDICTIONS,
            defaultValue: current ?? 'default',
          }),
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
          visibility: this.narrow('visibility', VISIBILITIES, visibility),
          jurisdiction: this.narrow('jurisdiction', JURISDICTION_VALUES, jurisdiction),
          key_name: keyName,
          key_permission: this.narrow('key permission', KEY_PERMISSIONS, keyPermission),
          // `allowed_origins` at the top level is deprecated in favor of this.
          ...(allowedOrigins === ''
            ? {}
            : {
                cors_settings: {
                  allowed_origins: allowedOrigins.split(',').map((origin) => origin.trim()),
                },
              }),
        }),
      )
    })

    this.emitJsonAndExit(bucket)

    ui.success(`Bucket \`${bucket.name}\` created.`)
  }

  /** A flag or a prompt hands back a string; the API takes one of a fixed list. */
  private narrow<T extends string>(label: string, allowed: readonly T[], value: string): T {
    const narrowed = oneOf(allowed, value)

    if (narrowed === undefined) {
      this.failAndExit(`Unknown ${label} [${value}]. Use one of: ${allowed.join(', ')}.`)
    }

    return narrowed
  }

  protected async createBucket(client: CloudClient, body: StoreFilesystem): Promise<Bucket> {
    const { data } = await client.POST('/buckets', { body })

    if (data === undefined) {
      throw new CloudError('Laravel Cloud did not return the created bucket.')
    }

    return BucketModel.fromResource(sameResource(data.data))
  }
}
