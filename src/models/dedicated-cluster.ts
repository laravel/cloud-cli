import { defineModel } from './define-model.js'
import type { DedicatedCluster } from './types.js'

export const DedicatedClusterModel = defineModel<DedicatedCluster>()({
  resourceType: 'clusters',
  fields: ['id', 'name', 'region', 'type', 'tenancyType', 'status', 'createdAt'],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    region: resource.attributes?.region ?? '',
    type: resource.attributes?.type ?? '',
    tenancyType: resource.attributes?.tenancy_type ?? '',
    status: resource.attributes?.status ?? '',
    createdAt: resource.attributes?.created_at ?? null,
  }),
})
