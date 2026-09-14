import { relationshipId } from '../api/jsonapi.js'
import { mask } from '../core/sensitive.js'
import { defineModel } from './define-model.js'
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
  ],
  mask: (application, reveal) => ({
    ...application,
    key: mask(application.key, reveal) ?? '',
    secret: mask(application.secret, reveal) ?? '',
  }),
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    appId: resource.attributes?.app_id ?? '',
    allowedOrigins: undeclaredArray(resource.attributes, 'allowed_origins'),
    pingInterval: resource.attributes?.ping_interval ?? 0,
    activityTimeout: resource.attributes?.activity_timeout ?? 0,
    maxMessageSize: resource.attributes?.max_message_size ?? 0,
    maxConnections: resource.attributes?.max_connections ?? 0,
    // The spec drops these from the generated types; see `openapi/normalize.mjs`.
    key: undeclaredString(resource.attributes, 'key') ?? '',
    secret: undeclaredString(resource.attributes, 'secret') ?? '',
    createdAt: resource.attributes?.created_at ?? null,
    serverId: relationshipId(resource.relationships?.server),
  }),
})
