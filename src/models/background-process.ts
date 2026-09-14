import { relationshipId } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { undeclaredOptionalRecord } from './read.js'
import type { BackgroundProcess } from './types.js'

/**
 * The queue settings live inside `config` on the wire and are flattened here, which is what the
 * PHP's `createFromResponse` does — the detail view lists them as fields of their own.
 */
export const BackgroundProcessModel = defineModel<BackgroundProcess>()({
  resourceType: 'background_processes',
  fields: [
    'id',
    'type',
    'processes',
    'command',
    'config',
    'strategyType',
    'strategyThreshold',
    'createdAt',
    'instanceId',
    'queue',
    'connection',
    'timeout',
    'sleep',
    'tries',
    'backoff',
    'rest',
    'force',
  ],
  fromResource: (resource) => {
    const config = undeclaredOptionalRecord(resource.attributes, 'config')
    const number = (key: string): number | null =>
      typeof config?.[key] === 'number' ? (config[key] as number) : null
    const text = (key: string): string | null =>
      typeof config?.[key] === 'string' ? (config[key] as string) : null

    return {
      id: resource.id,
      type: resource.attributes?.type ?? '',
      processes: resource.attributes?.processes ?? 0,
      command: resource.attributes?.command ?? '',
      config,
      strategyType: resource.attributes?.strategy_type ?? null,
      strategyThreshold: resource.attributes?.strategy_threshold ?? null,
      createdAt: resource.attributes?.created_at ?? null,
      instanceId: relationshipId(resource.relationships?.instance),
      queue: text('queue'),
      connection: text('connection'),
      timeout: number('timeout'),
      sleep: number('sleep'),
      tries: number('tries'),
      backoff: number('backoff'),
      rest: number('rest'),
      force: typeof config?.force === 'boolean' ? config.force : null,
    }
  },
})
