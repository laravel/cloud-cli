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
    'cloudflareStrategy',
    'downtime',
    'wildcardEnabled',
    'actionRequired',
    'lastVerifiedAt',
    'createdAt',
    'environmentId',
  ],
  fromResource: (resource) => {
    // A simplified domain, the shape some responses side-load, carries none of the verification
    // fields.
    const full =
      resource.attributes !== undefined && 'stage' in resource.attributes
        ? resource.attributes
        : undefined

    return {
      id: resource.id,
      name: resource.attributes?.name ?? '',
      type: resource.attributes?.type ?? '',
      hostnameStatus: resource.attributes?.hostname_status ?? '',
      sslStatus: resource.attributes?.ssl_status ?? '',
      originStatus: resource.attributes?.origin_status ?? '',
      stage: full?.stage ?? null,
      redirect: resource.attributes?.redirect ?? null,
      dnsRecords: undeclaredRecord(resource.attributes, 'dns_records'),
      wildcard: undeclaredOptionalRecord(resource.attributes, 'wildcard'),
      www: undeclaredOptionalRecord(resource.attributes, 'www'),
      cloudflareStrategy: full?.cloudflare_strategy ?? null,
      downtime: full?.downtime ?? null,
      wildcardEnabled: full?.wildcard_enabled ?? false,
      actionRequired: full?.action_required ?? null,
      lastVerifiedAt: resource.attributes?.last_verified_at ?? null,
      createdAt: resource.attributes?.created_at ?? null,
      environmentId: relationshipId(resource.relationships?.environment),
    }
  },
})

/** Derived rather than stored, so they cannot drift from the value they describe. */
export const domainStatus = (domain: Domain): string => domain.hostnameStatus

const ACTIONS: Record<string, string> = {
  add_txt_records: 'Add the TXT records to verify ownership',
  add_dns_records: 'Add the DNS records to point the domain at Laravel Cloud',
  failed: 'Verification failed',
}

/** The raw value for an action Cloud adds before this list learns it. */
export const actionRequiredLabel = (action: string | null): string | null =>
  action === null ? null : (ACTIONS[action] ?? action)

export const isPrimaryDomain = (domain: Domain): boolean => domain.type === 'root'

/**
 * The records still to be added, flattened for display: one line per record, labelled by the stage
 * that wants it. For a pending domain this is the whole reason to look at one.
 *
 * The shape: `ssl` is an array and `dcv`,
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
