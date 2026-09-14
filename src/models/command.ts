import { relationshipId } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import type { Command } from './types.js'

export const CommandModel = defineModel<Command>()({
  resourceType: 'commands',
  fields: [
    'id',
    'code',
    'status',
    'output',
    'exitCode',
    'failureReason',
    'startedAt',
    'finishedAt',
    'createdAt',
    'environmentId',
  ],
  fromResource: (resource) => ({
    id: resource.id,
    // The wire calls it `command`; the PHP DTO reads `code` and so always gets nothing.
    code: resource.attributes?.command ?? '',
    status: resource.attributes?.status ?? '',
    output: resource.attributes?.output ?? null,
    exitCode: resource.attributes?.exit_code ?? null,
    failureReason: resource.attributes?.failure_reason ?? null,
    startedAt: resource.attributes?.started_at ?? null,
    finishedAt: resource.attributes?.finished_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    environmentId: relationshipId(resource.relationships?.environment),
  }),
})

/** Port of `CommandStatus::label()` — the case name, underscores out, first letter up. */
export const commandStatusLabel = (status: string): string => {
  const words = status.replaceAll('_', ' ').replaceAll('.', ' ').toLowerCase()

  return words.charAt(0).toUpperCase() + words.slice(1)
}
