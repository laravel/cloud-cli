import { relationshipId } from '../api/jsonapi.js'
import { elapsedSeconds } from '../core/format.js'
import { defineModel } from './define-model.js'
import type { Command } from './types.js'

export const CommandModel = defineModel<Command>()({
  resourceType: 'commands',
  fields: [
    'id',
    'code',
    'status',
    'output',
    'outputTruncated',
    'outputUrl',
    'exitCode',
    'failureReason',
    'startedAt',
    'finishedAt',
    'createdAt',
    'environmentId',
  ],
  fromResource: (resource) => ({
    id: resource.id,
    // `code` is the key the `--json` contract advertises; the wire calls it `command`.
    code: resource.attributes?.command ?? '',
    status: resource.attributes?.status ?? '',
    output: resource.attributes?.output ?? null,
    outputTruncated: resource.attributes?.output_truncated ?? false,
    outputUrl: resource.attributes?.output_url ?? null,
    exitCode: resource.attributes?.exit_code ?? null,
    failureReason: resource.attributes?.failure_reason ?? null,
    startedAt: resource.attributes?.started_at ?? null,
    finishedAt: resource.attributes?.finished_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    environmentId: relationshipId(resource.relationships?.environment),
  }),
})

/**
 * `command.success` reads as `Success` — the last dotted segment, titled.
 *
 * The `command.` prefix is a namespace on the wire, not part of the name: titling the whole value
 * gives `Command success`, which stutters beside a row already labeled Status. **`DeploymentStatus`
 * must not be given the same rule** — there the prefix is part of the name, so `deployment.succeeded`
 * really is "Deployment succeeded" and `build.failed` really is "Build failed".
 */
export const commandStatusLabel = (status: string): string => {
  const name = status
    .slice(status.lastIndexOf('.') + 1)
    .replaceAll('_', ' ')
    .toLowerCase()

  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * Success or failure, and nothing in between.
 *
 * Taken on the status alone as well, because a code execution has the same statuses and a
 * different shape: `CommandStatus` is shared between the two resources, the models are not.
 */
export const statusIsFinished = (status: string): boolean =>
  status === 'command.success' || status === 'command.failure'

export const commandIsFinished = (command: Command): boolean => statusIsFinished(command.status)

export const commandSucceeded = (command: Command): boolean => command.status === 'command.success'

/** Seconds from `startedAt` to `finishedAt`, or to now while it is still running. */
export const commandSeconds = (command: Command, now: Date = new Date()): number =>
  elapsedSeconds(command.startedAt, command.finishedAt, now)

/** What a person is told when the output shown is not all of it, or null when it is. */
export const truncatedOutputWarning = (command: Command): string | null => {
  if (!command.outputTruncated) {
    return null
  }

  return command.outputUrl === null
    ? 'Output is truncated.'
    : `Output is truncated. Download the full output before the link expires in a few minutes: ${command.outputUrl}`
}
