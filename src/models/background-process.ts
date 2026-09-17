import { relationshipId } from '../api/jsonapi.js'
import { defineModel } from './define-model.js'
import { undeclaredOptionalRecord } from './read.js'
import type { BackgroundProcess } from './types.js'

/**
 * The queue settings live inside `config` on the wire and are flattened here — the detail view
 * lists them as fields of their own.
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
    const text = (key: string): string | null =>
      typeof config?.[key] === 'string' ? (config[key] as string) : null

    /**
     * Coerced, not type-checked.
     *
     * `config` is a free-form JSON column and the API validates it with `integer`, which accepts a
     * numeric string and stores it as one — so a worker written by either CLI, or by the
     * dashboard, can hold `"3"` as easily as `3`. Insisting on a number printed `—` for every
     * numeric setting where the value was perfectly readable. Coerce on the way in instead.
     */
    const number = (key: string): number | null => {
      const value = config?.[key]

      if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null
      }

      if (typeof value !== 'string' || value.trim() === '') {
        return null
      }

      const parsed = Number(value)

      return Number.isFinite(parsed) ? parsed : null
    }

    /** Same reason: stored as a boolean by one writer and as `"1"` by another. */
    const boolean = (key: string): boolean | null => {
      const value = config?.[key]

      if (typeof value === 'boolean') {
        return value
      }

      if (typeof value === 'number') {
        return value !== 0
      }

      if (typeof value !== 'string' || value === '') {
        return null
      }

      return value !== '0' && value.toLowerCase() !== 'false'
    }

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
      force: boolean('force'),
    }
  },
})
