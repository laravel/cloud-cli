import { setTimeout as sleep } from 'node:timers/promises'
import type { CloudClient } from '../api/client.js'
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
import { STATUS_POLL_MS, TICK_MS } from './polling.js'

/** Starting and watching a deployment, for `deploy` and anything else that has to redeploy. */

export async function startDeployment(
  client: CloudClient,
  environmentId: string,
): Promise<Deployment> {
  const { data } = await client.POST('/environments/{environment}/deployments', {
    params: { path: { environment: environmentId } },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the deployment it started.')
  }

  return DeploymentModel.fromResource(data.data, data.included)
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
