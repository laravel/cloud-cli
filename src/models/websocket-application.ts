import { relationshipId, resolveIncluded } from '../api/jsonapi.js'
import { mask } from '@laravel/baton/core'
import { defineModel } from './define-model.js'
import { WebsocketClusterModel } from './websocket-cluster.js'
import { undeclaredArray, undeclaredString } from './read.js'
import type { WebsocketApplication } from './types.js'

export const WebsocketApplicationModel = defineModel<WebsocketApplication>()({
  resourceType: 'websocketApplications',
  fields: [
    'id',
    'name',
    'appId',
    'allowedOrigins',
    'pingInterval',
    'activityTimeout',
    'maxMessageSize',
    'maxConnections',
    'key',
    'secret',
    'createdAt',
    'serverId',
    'server',
  ],
  // Only the secret. The key is the public client key and belongs in front-end config, so masking
  // it would break `websocket-application:get --json | jq .key`.
  mask: (application, reveal) => ({
    ...application,
    secret: mask(application.secret, reveal),
  }),
  fromResource: (resource, included) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    appId: resource.attributes?.app_id ?? '',
    allowedOrigins: undeclaredArray(resource.attributes, 'allowed_origins'),
    pingInterval: resource.attributes?.ping_interval ?? 0,
    activityTimeout: resource.attributes?.activity_timeout ?? 0,
    maxMessageSize: resource.attributes?.max_message_size ?? 0,
    maxConnections: resource.attributes?.max_connections ?? 0,
    // The spec drops these from the generated types; see `openapi/normalize.mjs`. Null, not
    // blank, when the token may not view credentials, so a hidden secret never reads as a masked one.
    key: undeclaredString(resource.attributes, 'key'),
    secret: undeclaredString(resource.attributes, 'secret'),
    createdAt: resource.attributes?.created_at ?? null,
    serverId: relationshipId(resource.relationships?.server),
    server: serverFrom(included, resource.relationships?.server),
  }),
})

/** Present only when the cluster was side-loaded. */
function serverFrom(
  included: Parameters<typeof resolveIncluded>[0],
  relationship: Parameters<typeof resolveIncluded>[1],
): WebsocketApplication['server'] {
  const resource = resolveIncluded(included, relationship, 'websocketServers')

  return resource === null ? null : WebsocketClusterModel.fromResource(resource, included)
}
