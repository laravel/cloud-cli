import { baseUrl } from '../core/cloud.js'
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

/** Where Resend is connected and its domains verified; the API can do neither. */
export const integrationsUrl = (organization: Organization): string =>
  `${baseUrl()}/org/${organization.slug}/settings/integrations`
