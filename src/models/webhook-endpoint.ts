import { mask } from '@laravel/baton/core'
import {
  webhookSubscribableEventValues,
  type WebhookEndpointResource,
  type WebhookEventType,
} from '../api/undocumented.js'
import type { FieldPath } from './define-model.js'
import type { WebhookEndpoint } from './types.js'

/**
 * Hand-rolled rather than a `defineModel`: the webhook routes are declared in `undocumented.ts`,
 * so `webhook_endpoints` is not a type the generated schema knows and `ResourceOfType` has nothing
 * to resolve.
 */

const FIELDS = [
  'id',
  'url',
  'events',
  'enabled',
  'lastDeliveryAt',
  'lastOutcome',
  'createdAt',
  'secret',
] as const satisfies readonly FieldPath<WebhookEndpoint>[]

export const WebhookEndpointModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (endpoint: WebhookEndpoint, reveal: boolean): WebhookEndpoint => ({
    ...endpoint,
    secret: mask(endpoint.secret, reveal),
  }),
  fromResource: (resource: WebhookEndpointResource): WebhookEndpoint => ({
    id: resource.id,
    url: resource.attributes?.url ?? '',
    events: resource.attributes?.events ?? [],
    enabled: resource.attributes?.enabled ?? false,
    lastDeliveryAt: resource.attributes?.last_delivery_at ?? null,
    lastOutcome: resource.attributes?.last_outcome ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    secret: resource.attributes?.secret ?? null,
  }),
}

const EVENT_LABELS: Record<WebhookEventType, string> = {
  'deployment.live': 'Deployment live',
  'deployment.succeeded': 'Deployment succeeded',
  'deployment.failed': 'Deployment failed',
  'deployment.post_deploy_failed': 'Post-deploy command failed',
  ping: 'Ping',
}

/** What an endpoint can subscribe to, in the order the API lists them. */
export const WEBHOOK_EVENTS = webhookSubscribableEventValues.map((value) => ({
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
