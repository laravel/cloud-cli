import { mask } from '@laravel/nib/contract'
import { defineModel } from './define-model.js'
import type { BucketKey } from './types.js'

/** The API calls the resource `filesystemKeys`. */
export const BucketKeyModel = defineModel<BucketKey>()({
  resourceType: 'filesystemKeys',
  fields: ['id', 'name', 'permission', 'createdAt', 'accessKeyId', 'secretAccessKey'],
  mask: (key, reveal) => ({ ...key, secretAccessKey: mask(key.secretAccessKey, reveal) }),
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    permission: resource.attributes?.permission ?? '',
    createdAt: resource.attributes?.created_at ?? null,
    accessKeyId: resource.attributes?.access_key_id ?? null,
    secretAccessKey: resource.attributes?.access_key_secret ?? null,
  }),
})
