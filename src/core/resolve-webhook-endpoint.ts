import type { Page } from '@laravel/baton/core'
import { nullIfNotFound } from '../api/errors.js'
import { oneOf, type RequestBody } from '../api/requests.js'
import { storeWebhookEndpointRequestEventsValues } from '../api/schema.js'
import { pageQuery, toPage } from '../api/pages.js'
import { WebhookDeliveryModel } from '../models/webhook-delivery.js'
import {
  WebhookEndpointModel,
  webhookEventLabel,
  webhookEventsLabel,
  webhookOutcomeLabel,
} from '../models/webhook-endpoint.js'
import type { Environment, WebhookDelivery, WebhookEndpoint } from '../models/types.js'
import { CloudError } from './errors.js'
import { dateTime } from './format.js'
import { memoize } from './memoize.js'
import { resolveEnvironment } from './resolve-environment.js'
import type { ResolverContext } from './resolvers.js'
import { resolver } from './resolve.js'

export const fetchWebhookEndpoints = async (
  context: ResolverContext,
  environmentId: string,
  page = 1,
): Promise<Page<WebhookEndpoint>> => {
  const { data } = await context.client.GET('/environments/{environment}/webhook-endpoints', {
    params: { path: { environment: environmentId }, query: pageQuery(page) },
  })

  return toPage(data, (resource) => WebhookEndpointModel.fromResource(resource))
}

const fetchOne = (context: ResolverContext, id: string): Promise<WebhookEndpoint | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/webhook-endpoints/{webhookEndpoint}', {
      params: { path: { webhookEndpoint: id } },
    })

    return data === undefined ? null : WebhookEndpointModel.fromResource(data.data)
  })

export const fetchWebhookDeliveries = async (
  context: ResolverContext,
  endpointId: string,
  page = 1,
): Promise<Page<WebhookDelivery>> => {
  const { data } = await context.client.GET('/webhook-endpoints/{webhookEndpoint}/deliveries', {
    params: { path: { webhookEndpoint: endpointId }, query: pageQuery(page) },
  })

  return toPage(data, (resource) => WebhookDeliveryModel.fromResource(resource))
}

/** How an endpoint reads in a table — the list command and the picker share it. */
export const WEBHOOK_ENDPOINT_COLUMNS = {
  headers: ['ID', 'URL', 'Events', 'Enabled', 'Last Delivery', 'Last Outcome'],
  row: (endpoint: WebhookEndpoint) => [
    endpoint.id,
    endpoint.url,
    webhookEventsLabel(endpoint.events),
    endpoint.enabled ? 'Yes' : 'No',
    dateTime(endpoint.lastDeliveryAt) ?? '—',
    endpoint.lastOutcome === null ? '—' : webhookOutcomeLabel(endpoint.lastOutcome),
  ],
}

export const WEBHOOK_DELIVERY_COLUMNS = {
  headers: ['ID', 'Event', 'Attempt', 'Outcome', 'Status', 'Duration', 'Created'],
  row: (delivery: WebhookDelivery) => [
    delivery.id,
    webhookEventLabel(delivery.event),
    String(delivery.attempt),
    webhookOutcomeLabel(delivery.outcome),
    deliveryStatus(delivery),
    deliveryDuration(delivery) ?? '—',
    dateTime(delivery.createdAt) ?? '—',
  ],
}

/** The response's status code, or why there was none. */
export const deliveryStatus = (delivery: WebhookDelivery): string =>
  delivery.response === null ? 'No response' : String(delivery.response.statusCode)

export const deliveryDuration = (delivery: WebhookDelivery): string | null =>
  delivery.durationMs === null ? null : `${delivery.durationMs}ms`

type WebhookSubscribableEvent = RequestBody<
  '/environments/{environment}/webhook-endpoints',
  'post'
>['events'][number]

/**
 * A flag or the multiselect hands back strings; the API takes one of four. Checked here so an
 * unknown event is refused by name rather than as a 422 on `events.0`.
 */
export function subscribableEvents(events: readonly string[]): WebhookSubscribableEvent[] {
  return events.map((event) => {
    const known = oneOf(storeWebhookEndpointRequestEventsValues, event)

    if (known === undefined) {
      throw new CloudError(
        `Unknown event [${event}]. Use one of: ${storeWebhookEndpointRequestEventsValues.join(', ')}.`,
        { code: 'invalid_usage' },
      )
    }

    return known
  })
}

/**
 * An endpoint has no name, so the URL stands in for one: it is what anyone would type back.
 *
 * Its id prefix is not documented, so rather than guess one this tells an id from a URL by the
 * scheme. Anything that is not a URL is tried as an id first, and a 404 falls through to matching
 * the environment's endpoints.
 */
export function resolveWebhookEndpoint(
  context: ResolverContext,
  identifier?: string,
  options: {
    environment?: Environment | string | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<WebhookEndpoint> {
  const scope = memoize(async (): Promise<Environment> =>
    typeof options.environment === 'object'
      ? options.environment
      : resolveEnvironment(context, options.environment),
  )

  return resolver<WebhookEndpoint>({
    label: 'Webhook endpoint',
    listCommand: 'webhook-endpoint:list',
    words: { identifier: 'webhook endpoint ID or URL' },
    isId: (candidate) => !candidate.includes('://'),
    id: (endpoint) => endpoint.id,
    name: (endpoint) => endpoint.url,
    fetchOne,
    scope,
    fetchPage: async (inner, page) => fetchWebhookEndpoints(inner, (await scope()).id, page),
    columns: WEBHOOK_ENDPOINT_COLUMNS,
  })(context, identifier, { announce: options.announce })
}
