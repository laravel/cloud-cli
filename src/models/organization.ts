import { defineModel } from './define-model.js'
import type { Organization } from './types.js'

export const OrganizationModel = defineModel<Organization>()({
  resourceType: 'organizations',
  fields: ['id', 'name', 'slug'],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    slug: resource.attributes?.slug ?? '',
  }),
})
