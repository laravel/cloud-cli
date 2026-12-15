import { cli } from '@laravel/baton/oclif'
import { CloudCommand } from '../core/cloud-command.js'
import { byVersion } from '../core/database-types.js'
import { CloudError } from '../core/errors.js'
import { runByLaravelCli } from '../core/laravel-cli.js'
import {
  howToUpdate,
  installedVersion,
  installerFor,
  installerLabel,
  latestVersion,
  launchPaths,
  runUpgrade,
  upgradeCommand,
} from '../core/self-update.js'
import { DEFAULT_REGISTRY } from '../core/update-notice.js'

export default class SelfUpdate extends CloudCommand {
  static override description = 'Update the CLI to the latest version'

  static override examples = cli('self-update', 'self-update --json')

  async run(): Promise<void> {
    const { flags } = await this.parse(SelfUpdate)
    const ui = this.open('Update CLI', flags)

    const { name, version: previous } = this.config

    // The Laravel CLI asks its extensions never to update themselves, whichever copy it found.
    if (runByLaravelCli()) {
      const how = howToUpdate(name)

      throw new CloudError(
        how === null
          ? 'The Laravel CLI installs and upgrades this copy. Run `laravel extension upgrade cloud` to update it.'
          : `The Laravel CLI runs this copy, so it does not update itself. ${how}`,
      )
    }

    const installer = installerFor(launchPaths())
    const registry = this.config.scopedEnvVar('NPM_REGISTRY') ?? DEFAULT_REGISTRY

    const latest = await ui.spin('Checking for a newer version...', () =>
      latestVersion(registry, name),
    )

    if (byVersion(latest, previous) <= 0) {
      this.respond({ installer, previous, latest, current: previous, updated: false })

      ui.success(`Already on the latest version, \`${previous}\`.`)

      return
    }

    if (installer === null) {
      throw new CloudError(
        `Version \`${latest}\` is available, but this copy of the CLI was not installed globally with Homebrew, npm, pnpm, Bun or Yarn. Update it the way you installed it, such as \`brew upgrade laravel/cloud-cli/cloud\` or \`npm install --global ${name}@latest\`.`,
      )
    }

    const [command, args] = upgradeCommand(installer, name, latest)

    await ui.spin(`Updating to \`${latest}\` with ${installerLabel(installer)}...`, () =>
      runUpgrade(command, args),
    )

    const current = await installedVersion(this.config.bin)

    this.respond({ installer, previous, latest, current, updated: current === latest })

    if (current === latest) {
      ui.success(`CLI updated from \`${previous}\` to \`${latest}\`.`)

      return
    }

    ui.warning(
      installer === 'homebrew'
        ? `Homebrew finished, but \`${this.config.bin} --version\` reports \`${current ?? 'nothing'}\`. Its formula may not have \`${latest}\` yet; try again later.`
        : `${installerLabel(installer)} installed \`${latest}\`, but \`${this.config.bin} --version\` reports \`${current ?? 'nothing'}\`. Another \`${this.config.bin}\` may come first on your PATH.`,
    )
  }
}
