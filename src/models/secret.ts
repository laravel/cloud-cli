import { defineModel } from './define-model.js'
import type { Secret } from './types.js'

export const SecretModel = defineModel<Secret>()({
  resourceType: 'secrets',
  fields: ['id', 'key', 'notes', 'createdAt', 'updatedAt'],
  fromResource: (resource) => ({
    id: resource.id,
    key: resource.attributes?.key ?? '',
    notes: resource.attributes?.notes ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    updatedAt: resource.attributes?.updated_at ?? null,
  }),
})
