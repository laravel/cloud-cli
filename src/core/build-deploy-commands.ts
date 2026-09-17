import type { CloudClient } from '../api/client.js'
import type { RequestBody } from '../api/requests.js'
import type { Environment } from '../models/types.js'
import type { Ui } from '../ui/headless.js'

/**
 * The two commands an environment runs, asked for together.
 *
 * Port of `UpdatesBuildDeployCommands`. `deploy` offers this after a failure and `ship` before the
 * first one, which is the whole reason it is not simply `environment:update` — the point is to
 * correct what just went wrong without leaving the run you are in.
 */

type Body = RequestBody<'/environments/{environment}', 'patch'>

export async function updateCommands(
  client: CloudClient,
  ui: Ui,
  environment: Environment,
): Promise<void> {
  const build = await ui.textarea({
    label: 'Build command',
    defaultValue: environment.buildCommand ?? '',
    required: true,
  })

  const deploy = await ui.textarea({
    label: 'Deploy command',
    defaultValue: environment.deployCommand ?? '',
    required: true,
  })

  const body: Body = { build_command: build, deploy_command: deploy }

  await ui.task({ label: 'Updating commands' }, async () => {
    await client.PATCH('/environments/{environment}', {
      params: { path: { environment: environment.id } },
      body,
    })
  })
}
