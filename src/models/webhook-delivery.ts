import type { WebhookDeliveryResource } from '../api/undocumented.js'
import type { FieldPath } from './define-model.js'
import type { WebhookDelivery } from './types.js'

/** Hand-rolled for the same reason as `webhook-endpoint.ts`: the schema does not know the type. */

const FIELDS = [
  'id',
  'eventId',
  'event',
  'attempt',
  'outcome',
  'request',
  'response',
  'error',
  'durationMs',
  'createdAt',
] as const satisfies readonly FieldPath<WebhookDelivery>[]

export const WebhookDeliveryModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (delivery: WebhookDelivery): WebhookDelivery => delivery,
  fromResource: (resource: WebhookDeliveryResource): WebhookDelivery => {
    const attributes = resource.attributes
    const response = attributes?.response ?? null

    return {
      id: resource.id,
      eventId: attributes?.event_id ?? '',
      event: attributes?.event ?? '',
      attempt: attributes?.attempt ?? 0,
      outcome: attributes?.outcome ?? '',
      request: {
        url: attributes?.request.url ?? '',
        headers: attributes?.request.headers ?? {},
        body: attributes?.request.body ?? '',
      },
      response:
        response === null
          ? null
          : { statusCode: response.status_code, headers: response.headers, body: response.body },
      error: attributes?.error ?? null,
      durationMs: attributes?.duration_ms ?? null,
      createdAt: attributes?.created_at ?? null,
    }
  },
}

export const deliverySucceeded = (delivery: WebhookDelivery): boolean =>
  delivery.outcome === 'succeeded'
