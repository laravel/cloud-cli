import { setTimeout as sleep } from 'node:timers/promises'
import type { CloudClient } from '../api/client.js'
import { relationshipId } from '../api/jsonapi.js'
import {
  deploymentIsFinished,
  DeploymentModel,
  deploymentMonitorLabel,
  deploymentSeconds,
} from '../models/deployment.js'
import type { Deployment } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { CloudError } from './errors.js'
import { duration } from './format.js'
import { QUEUED_POLL_MS, STATUS_POLL_MS, TICK_MS } from './polling.js'

/** Starting and watching a deployment, for `deploy` and anything else that has to redeploy. */

/**
 * Cloud holds a deployment back while the environment's resources are still provisioning, which is
 * what a deploy straight after `ship` meets. It answers 202 with a queued deployment, which is not
 * a deployment and has its own id.
 */
export type StartedDeployment =
  | { queued: false; deployment: Deployment }
  | { queued: true; id: string }

/** Without a full stop, because it is also a `--json` message. */
export const QUEUED_MESSAGE =
  "Deployment queued until the environment's resources finish provisioning"

export async function startDeployment(
  client: CloudClient,
  environmentId: string,
): Promise<StartedDeployment> {
  const { data } = await client.POST('/environments/{environment}/deployments', {
    params: { path: { environment: environmentId } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the deployment it started.')
  }

  if (data.data.type === 'queuedDeployments') {
    return { queued: true, id: data.data.id }
  }

  return { queued: false, deployment: DeploymentModel.fromResource(data.data, data.included) }
}

/** Starts a new deployment from the target's build. Unlike a deploy, it never comes back queued. */
export async function startRollback(client: CloudClient, targetId: string): Promise<Deployment> {
  const { data } = await client.POST('/deployments/{deployment}/rollback', {
    params: { path: { deployment: targetId } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the rollback it started.')
  }

  return DeploymentModel.fromResource(data.data, data.included)
}

/**
 * Waits for Cloud to start a queued deployment, and returns the deployment it started. Anything
 * else — failed, expired, canceled — ends the command, since there is nothing to watch.
 */
export async function awaitQueuedDeployment(
  ui: Ui,
  client: CloudClient,
  id: string,
): Promise<Deployment> {
  const outcome = await waitForQueuedDeployment(ui, client, id)

  if (typeof outcome === 'string') {
    throw new CloudError(`Could not start the deployment: ${outcome}.`, { code: 'command_failed' })
  }

  return outcome
}

/**
 * As `awaitQueuedDeployment`, but hands back why the deployment never started instead of ending
 * the command, for a caller with more to do either way.
 */
export function waitForQueuedDeployment(
  ui: Ui,
  client: CloudClient,
  id: string,
): Promise<Deployment | string> {
  return ui.spin('Waiting for resources to finish provisioning...', async () => {
    let latest = await fetchQueued(client, id)

    while (latest.attributes?.status === 'pending') {
      await sleep(QUEUED_POLL_MS)
      latest = await fetchQueued(client, id)
    }

    const deploymentId = relationshipId(latest.relationships?.deployment)

    return latest.attributes?.status === 'promoted' && deploymentId !== null
      ? poll(client, deploymentId)
      : notStartedReason(latest.attributes?.status, latest.attributes?.failure_reason)
  })
}

const notStartedReason = (status: string | undefined, failure: string | null | undefined) =>
  failure ??
  (status === 'promoted'
    ? 'Laravel Cloud started it but did not say which deployment it became'
    : `the queued deployment ${status === 'cancelled' ? 'was canceled' : (status ?? 'stopped')}`)

async function fetchQueued(client: CloudClient, id: string) {
  const { data } = await client.GET('/queued-deployments/{queuedDeployment}', {
    params: { path: { queuedDeployment: id }, query: { include: ['deployment'] } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the queued deployment.')
  }

  return data.data
}

/**
 * Polls until the deployment stops moving, drawing the elapsed time and the status as it goes.
 *
 * `onChange` hears each *status change* rather than each tick, so a headless caller can report the
 * same events without a thousand identical lines in a CI log.
 */
export async function watchDeployment(
  ui: Ui,
  client: CloudClient,
  started: Deployment,
  onChange: (deployment: Deployment, label: string) => void = () => {},
): Promise<Deployment> {
  let latest = started
  let announced = ''

  await ui.task({ label: 'Deploying' }, async (log) => {
    let sincePoll = STATUS_POLL_MS
    let running = true

    while (running) {
      if (sincePoll >= STATUS_POLL_MS) {
        latest = await poll(client, latest.id)
        sincePoll = 0
      }

      const label = deploymentMonitorLabel(latest.status)

      log.status(`${duration(deploymentSeconds(latest))} ${label}`)

      if (announced !== label) {
        announced = label
        onChange(latest, label)
      }

      running = !deploymentIsFinished(latest)

      if (running) {
        await sleep(TICK_MS)
        sincePoll += TICK_MS
      }
    }
  })

  return latest
}

async function poll(client: CloudClient, id: string): Promise<Deployment> {
  const { data } = await client.GET('/deployments/{deployment}', {
    params: { path: { deployment: id }, query: { include: ['environment', 'initiator'] } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the deployment.')
  }

  return DeploymentModel.fromResource(data.data, data.included)
}
