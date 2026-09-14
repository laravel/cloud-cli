import { defineModel } from './define-model.js'
import type { DedicatedCluster } from './types.js'

export const DedicatedClusterModel = defineModel<DedicatedCluster>()({
  resourceType: 'clusters',
  fields: ['id', 'name', 'region', 'status'],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    region: resource.attributes?.region ?? '',
    status: resource.attributes?.status ?? '',
  }),
})
