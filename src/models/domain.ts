import { relationshipId } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { undeclaredArray, undeclaredOptionalRecord } from './read.js'
import type { Domain } from './types.js'

export const DomainModel = defineModel<Domain>()({
  resourceType: 'domains',
  fields: [
    'id',
    'name',
    'type',
    'hostnameStatus',
    'sslStatus',
    'originStatus',
    'redirect',
    'dnsRecords',
    'wildcard',
    'www',
    'lastVerifiedAt',
    'createdAt',
    'environmentId',
  ],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    type: resource.attributes?.type ?? '',
    hostnameStatus: resource.attributes?.hostname_status ?? '',
    sslStatus: resource.attributes?.ssl_status ?? '',
    originStatus: resource.attributes?.origin_status ?? '',
    redirect: resource.attributes?.redirect ?? null,
    dnsRecords: undeclaredArray(resource.attributes, 'dns_records'),
    wildcard: undeclaredOptionalRecord(resource.attributes, 'wildcard'),
    www: undeclaredOptionalRecord(resource.attributes, 'www'),
    lastVerifiedAt: resource.attributes?.last_verified_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    environmentId: relationshipId(resource.relationships?.environment),
  }),
})

/** The PHP exposes these as methods on the DTO; here they read from the value. */
export const domainStatus = (domain: Domain): string => domain.hostnameStatus

export const isPrimaryDomain = (domain: Domain): boolean => domain.type === 'root'
