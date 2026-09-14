import { defineModel } from './define-model.js'
import type { DatabaseSnapshot } from './types.js'

export const DatabaseSnapshotModel = defineModel<DatabaseSnapshot>()({
  resourceType: 'database_snapshots',
  fields: ['id', 'name', 'createdAt', 'status'],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    createdAt: resource.attributes?.created_at ?? null,
    status: resource.attributes?.status ?? null,
  }),
})
