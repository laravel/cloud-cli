import { defineModel } from './define-model.js'
import type { EdgeNetwork } from './types.js'

export const EdgeNetworkModel = defineModel<EdgeNetwork>()({
  resourceType: 'edge_networks',
  fields: ['id', 'name', 'domain', 'tenancyType', 'status', 'createdAt'],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    domain: resource.attributes?.domain ?? '',
    tenancyType: resource.attributes?.tenancy_type ?? '',
    status: resource.attributes?.status ?? '',
    createdAt: resource.attributes?.created_at ?? null,
  }),
})
