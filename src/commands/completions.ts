import type { Ui } from '@laravel/baton/headless'
import { Completions as BatonCompletions } from '@laravel/baton/oclif'
import { CloudCommand } from '../core/cloud-command.js'
import { CloudError } from '../core/errors.js'
import { runByLaravelCli } from '../core/laravel-cli.js'

/** Baton's, with Cloud's global flags so its help reads like every other command's. */
export default class Completions extends BatonCompletions {
  static override baseFlags = CloudCommand.baseFlags

  /**
   * Refuses under the Laravel CLI, straight after the title. The scripts complete the standalone
   * `cloud` command, which an extension install doesn't put on the PATH, and nothing here can
   * complete `laravel cloud`.
   */
  protected override open(intro: string, flags: Record<string, unknown>): Ui {
    const ui = super.open(intro, flags)

    if (runByLaravelCli()) {
      throw new CloudError(
        'Shell completions cover the standalone `cloud` command, so they cannot complete `laravel cloud`.',
      )
    }

    return ui
  }
}
