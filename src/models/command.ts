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
    exitCode: resource.attributes?.exit_code ?? null,
    failureReason: resource.attributes?.failure_reason ?? null,
    startedAt: resource.attributes?.started_at ?? null,
    finishedAt: resource.attributes?.finished_at ?? null,
    createdAt: resource.attributes?.created_at ?? null,
    environmentId: relationshipId(resource.relationships?.environment),
  }),
})

/**
 * Port of `CommandStatus::label()`, which titles the enum's *case* name.
 *
 * The case names here are bare — `SUCCESS`, `RUNNING` — while the values carry a `command.`
 * prefix, so the label is the last dotted segment and nothing else. Ours titled the whole value
 * and printed `Command success` where the PHP prints `Success`, which reads as a stutter beside a
 * row already labelled Status. `DeploymentStatus` is not the same shape and must not be given the
 * same rule: its case names carry the prefix, so `deployment.succeeded` really is
 * "Deployment succeeded".
 */
export const commandStatusLabel = (status: string): string => {
  const name = status
    .slice(status.lastIndexOf('.') + 1)
    .replaceAll('_', ' ')
    .toLowerCase()

  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * `Command::isFinished()` — success or failure, and nothing in between.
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
