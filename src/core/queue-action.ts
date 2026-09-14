import type { CloudClient } from '../api/client.js'
import type { Document, ResourceOfType } from '../api/jsonapi.js'
import { InstanceModel } from '../models/instance.js'
import type { Instance } from '../models/types.js'
import { CloudError } from './errors.js'

/**
 * Pausing, resuming, purging and defaulting a managed queue are one POST each, and each hands the
 * instance back in its new state.
 */

export type QueueAction =
  | '/instances/{instance}/pause'
  | '/instances/{instance}/resume'
  | '/instances/{instance}/purge'
  | '/instances/{instance}/default'

export async function actOnQueue(
  client: CloudClient,
  action: QueueAction,
  instanceId: string,
): Promise<Instance> {
  const response = await client.POST(action, { params: { path: { instance: instanceId } } })

  // The four answer identically, but a union of four response types has nothing to narrow on.
  const body = response.data as Document<ResourceOfType<'instances'>> | undefined

  if (body === undefined) {
    throw new CloudError('Laravel Cloud did not return the managed queue.')
  }

  return InstanceModel.fromResource(body.data, body.included)
}
