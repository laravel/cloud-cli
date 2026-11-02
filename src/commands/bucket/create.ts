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
import { CORS_FLAGS, CORS_SETTINGS, type Cors } from '../../core/bucket-cors.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { BucketModel, JURISDICTIONS, LOCATION_HINTS } from '../../models/bucket.js'
import { filesystemLocationHintValues } from '../../api/schema.js'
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

const JURISDICTION_VALUES: BucketJurisdiction[] = ['default', 'eu', 'us']

export default class BucketCreate extends CloudCommand {
  static override description = 'Create an object storage bucket'

  static override examples = cli('bucket:create', 'bucket:create --name=assets --visibility=public')

  static override flags = {
    name: Flags.string({ description: 'Bucket name' }),
    // Never sent: a bucket takes no region. Kept so scripts that pass it still run.
    region: Flags.string({ description: 'Region (unused)', hidden: true }),
    visibility: Flags.string({ description: 'Visibility (private or public)' }),
    jurisdiction: Flags.string({ description: 'Jurisdiction (default, eu, or us)' }),
    'location-hint': Flags.string({
      description: `Where the bucket data is placed (${filesystemLocationHintValues.join(', ')}; only automatic with an eu or us jurisdiction)`,
    }),
    'key-name': Flags.string({ description: 'Key name (required for S3 compatible buckets)' }),
    'key-permission': Flags.string({ description: 'Key permission (read_only or read_write)' }),
    ...CORS_FLAGS,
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
            hint: 'Where the bucket stores its data.',
          }),
        fallback: () => 'default',
      })

      // A jurisdiction pins the data already, so a hint is only asked for without one. A flag is
      // still sent, so the API can say why it does not apply.
      const locationHint =
        jurisdiction === 'default'
          ? await form.field<string>('location_hint', {
              prompt: (current) =>
                ui.select({
                  label: 'Location hint',
                  options: LOCATION_HINTS,
                  defaultValue: current ?? 'automatic',
                  hint: "Where the bucket's data is placed.",
                }),
              fallback: () => 'automatic',
            })
          : form.declare('location_hint')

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

      // Only the origins are asked for. The rest start from Cloud's defaults — every method, any
      // header — which is what nearly everyone wants, so they are flags and not four more questions.
      const cors: Cors = {}

      for (const setting of CORS_SETTINGS) {
        const key = `cors_settings.${setting.key}`
        const raw =
          setting.key === 'allowed_origins'
            ? await form.field<string>(key, {
                flag: setting.flag,
                prompt: (current) => setting.ask(ui, null, current),
                fallback: () => '',
              })
            : form.declare(key, { flag: setting.flag })

        if (raw !== undefined && raw !== '') {
          setting.write(cors, raw)
        }
      }

      return ui.spin('Creating bucket...', () =>
        this.createBucket(client, {
          name,
          visibility: this.narrow('visibility', VISIBILITIES, visibility),
          jurisdiction: this.narrow('jurisdiction', JURISDICTION_VALUES, jurisdiction),
          ...(locationHint === undefined
            ? {}
            : {
                location_hint: this.narrow(
                  'location hint',
                  filesystemLocationHintValues,
                  locationHint,
                ),
              }),
          key_name: keyName,
          key_permission: this.narrow('key permission', KEY_PERMISSIONS, keyPermission),
          // `allowed_origins` at the top level is deprecated in favor of this.
          ...(Object.keys(cors).length === 0 ? {} : { cors_settings: cors }),
        }),
      )
    })

    this.respond(bucket)

    ui.success(`Bucket \`${bucket.name}\` created.`)
  }

  /** A flag or a prompt hands back a string; the API takes one of a fixed list. */
  private narrow<T extends string>(label: string, allowed: readonly T[], value: string): T {
    const narrowed = oneOf(allowed, value)

    if (narrowed === undefined) {
      throw new CloudError(`Unknown ${label} [${value}]. Use one of: ${allowed.join(', ')}.`)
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
