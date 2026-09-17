import { defineModel } from './define-model.js'
import type { DatabaseSnapshot } from './types.js'

export const DatabaseSnapshotModel = defineModel<DatabaseSnapshot>()({
  resourceType: 'database_snapshots',
  fields: [
    'id',
    'name',
    'description',
    'type',
    'status',
    'storageBytes',
    'pitrEnabled',
    'pitrEndsAt',
    'completedAt',
    'createdAt',
  ],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    description: resource.attributes?.description ?? null,
    type: resource.attributes?.type ?? null,
    status: resource.attributes?.status ?? null,
    storageBytes: resource.attributes?.storage_bytes ?? null,
    pitrEnabled: resource.attributes?.pitr_enabled ?? null,
    pitrEndsAt: resource.attributes?.pitr_ends_at ?? null,
    completedAt: resource.attributes?.completed_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
  }),
})
