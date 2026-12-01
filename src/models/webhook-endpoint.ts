import { mask } from '@laravel/baton/core'
import { storeWebhookEndpointRequestEventsValues, type components } from '../api/schema.js'
import { defineModel } from './define-model.js'
import type { WebhookEndpoint } from './types.js'

type WebhookEventType = components['schemas']['WebhookEventType']

export const WebhookEndpointModel = defineModel<WebhookEndpoint>()({
  resourceType: 'webhook_endpoints',
  fields: [
    'id',
    'url',
    'events',
    'enabled',
    'lastDeliveryAt',
    'lastOutcome',
    'createdAt',
    'secret',
  ],
  mask: (endpoint, reveal) => ({ ...endpoint, secret: mask(endpoint.secret, reveal) }),
  fromResource: (resource) => ({
    id: resource.id,
    url: resource.attributes?.url ?? '',
    events: resource.attributes?.events ?? [],
    enabled: resource.attributes?.enabled ?? false,
    lastDeliveryAt: resource.attributes?.last_delivery_at ?? null,
    lastOutcome: resource.attributes?.last_outcome ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    secret: resource.attributes?.secret ?? null,
  }),
})

const EVENT_LABELS: Record<WebhookEventType, string> = {
  'deployment.live': 'Deployment live',
  'deployment.succeeded': 'Deployment succeeded',
  'deployment.failed': 'Deployment failed',
  'deployment.post_deploy_failed': 'Post-deploy command failed',
  ping: 'Ping',
}

/**
 * What an endpoint can subscribe to, in the order the API lists them: `WebhookEventType` less
 * `ping`, which only a test sends.
 */
export const WEBHOOK_EVENTS = storeWebhookEndpointRequestEventsValues.map((value) => ({
  value,
  label: EVENT_LABELS[value],
}))

/** Looked up by any string: a delivery's event comes off the wire. */
const LABELS_BY_NAME: Readonly<Record<string, string>> = EVENT_LABELS

/** The raw value for an event Cloud adds before this list learns it. */
export const webhookEventLabel = (event: string): string => LABELS_BY_NAME[event] ?? event

const OUTCOMES: Record<string, string> = {
  pending: 'Pending',
  succeeded: 'Succeeded',
  failed: 'Failed',
  blocked: 'Blocked',
}

export const webhookOutcomeLabel = (outcome: string): string => OUTCOMES[outcome] ?? outcome

export const webhookEventsLabel = (events: readonly string[]): string =>
  events.map(webhookEventLabel).join(', ')
