import { mask } from '@laravel/baton/core'
import { relationshipIds, resolveIncludedCollection } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { EnvironmentModel } from './environment.js'
import type { ModelGatewayKey } from './types.js'

export const ModelGatewayKeyModel = defineModel<ModelGatewayKey>()({
  resourceType: 'model_gateway_keys',
  fields: [
    'id',
    'name',
    'key',
    'prefix',
    'lastFour',
    'accessLevel',
    'budgetCents',
    'budgetExhaustedAt',
    'spendCents',
    'budgetRemainingCents',
    'budgetResetsAt',
    'lastAccessedAt',
    'revokedAt',
    'createdAt',
    'environmentIds',
    'environments',
  ],
  defaultIncludes: ['environments'],
  mask: (key, reveal) => ({
    ...key,
    key: mask(key.key, reveal),
    environments: key.environments.map((environment) => EnvironmentModel.mask(environment, reveal)),
  }),
  fromResource: (resource, included) => {
    const attributes = resource.attributes
    const relationships = resource.relationships

    return {
      id: resource.id,
      name: attributes?.name ?? '',
      key: attributes?.key ?? null,
      prefix: attributes?.prefix ?? '',
      lastFour: attributes?.last_four ?? '',
      accessLevel: attributes?.access_level ?? '',
      budgetCents: attributes?.budget_cents ?? null,
      budgetExhaustedAt: attributes?.budget_exhausted_at ?? null,
      spendCents: attributes?.spend_cents ?? null,
      budgetRemainingCents: attributes?.budget_remaining_cents ?? null,
      budgetResetsAt: attributes?.budget_resets_at ?? null,
      lastAccessedAt: attributes?.last_accessed_at ?? null,
      revokedAt: attributes?.revoked_at ?? null,
      createdAt: attributes?.created_at ?? null,
      environmentIds: relationshipIds(relationships?.environments),
      environments: resolveIncludedCollection(
        included,
        relationships?.environments,
        'environments',
      ).map((environment) => EnvironmentModel.fromResource(environment, included)),
    }
  },
})

/** How a key reads when the secret is not there: `lcai_…a1b2`. */
export const keyHint = (key: Pick<ModelGatewayKey, 'prefix' | 'lastFour'>): string =>
  `${key.prefix}…${key.lastFour}`
