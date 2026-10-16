import { defineModel } from './define-model.js'
import type { ResendDomain } from './types.js'

export const ResendDomainModel = defineModel<ResendDomain>()({
  resourceType: 'resend_domains',
  fields: ['id', 'name', 'region', 'status', 'records', 'lastVerifiedAt', 'createdAt'],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    region: resource.attributes?.region ?? '',
    status: resource.attributes?.status ?? '',
    records: resource.attributes?.records ?? [],
    lastVerifiedAt: resource.attributes?.last_verified_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
  }),
})
