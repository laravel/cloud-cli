import { relationshipId } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import type { ScheduledCommand } from './types.js'

export const ScheduledCommandModel = defineModel<ScheduledCommand>()({
  resourceType: 'scheduled_commands',
  fields: ['id', 'command', 'schedule', 'name', 'createdAt', 'instanceId'],
  fromResource: (resource) => ({
    id: resource.id,
    command: resource.attributes?.command ?? '',
    schedule: resource.attributes?.schedule ?? '',
    name: resource.attributes?.name ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    instanceId: relationshipId(resource.relationships?.instance),
  }),
})
