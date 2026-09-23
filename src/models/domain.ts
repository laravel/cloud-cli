import { relationshipId } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { undeclaredOptionalRecord, undeclaredRecord } from './read.js'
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
    'stage',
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
    // A simplified domain, the shape some responses side-load, carries no stage.
    stage:
      resource.attributes !== undefined && 'stage' in resource.attributes
        ? resource.attributes.stage
        : null,
    redirect: resource.attributes?.redirect ?? null,
    dnsRecords: undeclaredRecord(resource.attributes, 'dns_records'),
    wildcard: undeclaredOptionalRecord(resource.attributes, 'wildcard'),
    www: undeclaredOptionalRecord(resource.attributes, 'www'),
    lastVerifiedAt: resource.attributes?.last_verified_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    environmentId: relationshipId(resource.relationships?.environment),
  }),
})

/** Derived rather than stored, so they cannot drift from the value they describe. */
export const domainStatus = (domain: Domain): string => domain.hostnameStatus

export const isPrimaryDomain = (domain: Domain): boolean => domain.type === 'root'

/**
 * The records still to be added, flattened for display: one line per record, labelled by the stage
 * that wants it. For a pending domain this is the whole reason to look at one.
 *
 * The shape is read from the Cloud application, not guessed: `ssl` is an array and `dcv`,
 * `origin`, `origin_cname` and `pre_verification` are each a single record or null. Handle both.
 */
export function dnsRecordLines(domain: Domain): string[] {
  const lines: string[] = []

  for (const [group, entry] of Object.entries(domain.dnsRecords)) {
    for (const record of Array.isArray(entry) ? entry : [entry]) {
      if (typeof record !== 'object' || record === null) {
        continue
      }

      const { type, name, value } = record as { type?: string; name?: string; value?: string }

      lines.push(`${group}  ${type ?? '?'}  ${name ?? '—'}  ${value ?? '—'}`)
    }
  }

  return lines
}
