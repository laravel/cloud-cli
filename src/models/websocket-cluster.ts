import { relationshipIds } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import type { WebsocketCluster } from './types.js'

/** The PHP calls this a cluster; the API calls the resource `websocketServers`. */
export const WebsocketClusterModel = defineModel<WebsocketCluster>()({
  resourceType: 'websocketServers',
  fields: [
    'id',
    'name',
    'type',
    'region',
    'status',
    'maxConnections',
    'connectionDistributionStrategy',
    'hostname',
    'createdAt',
    'applicationIds',
  ],
  fromResource: (resource) => ({
    id: resource.id,
    name: resource.attributes?.name ?? '',
    type: resource.attributes?.type ?? '',
    region: resource.attributes?.region ?? '',
    status: resource.attributes?.status ?? '',
    maxConnections: String(resource.attributes?.max_connections ?? ''),
    connectionDistributionStrategy: resource.attributes?.connection_distribution_strategy ?? '',
    hostname: resource.attributes?.hostname ?? '',
    createdAt: resource.attributes?.created_at ?? null,
    applicationIds: relationshipIds(resource.relationships?.applications),
  }),
})
