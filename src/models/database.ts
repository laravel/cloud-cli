import { defineModel } from './define-model.js'
import type { Database } from './types.js'

/** The API calls this resource `databaseSchemas`. */
export const DatabaseModel = defineModel<Database>()({
  resourceType: 'databaseSchemas',
  fields: ['id', 'name', 'createdAt'],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    createdAt: resource.attributes?.created_at ?? null,
  }),
})
