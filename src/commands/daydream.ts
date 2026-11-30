import { CloudCommand } from '../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { readSky } from '../core/daydream.js'
import { duration } from '../core/format.js'

/**
 * An easter egg: hidden from help and completions, found by those who go looking.
 *
 * A JSON run still answers, with the forecast it would have drawn, since every command works
 * headlessly and the weather is a real reading of the organization.
 */
export default class Daydream extends CloudCommand {
  static override description = "Watch your organization's environments drift by as clouds"

  static override hidden = true

  static override examples = cli('daydream')

  async run(): Promise<void> {
    const { flags } = await this.parse(Daydream)
    const { ui, context } = await this.begin('Daydream', flags)

    const clouds = await ui.spin('Fetching applications...', () => readSky(context))

    this.respond(clouds)

    const started = Date.now()

    await ui.daydream({ initial: clouds, read: () => readSky(context) })

    ui.success(`Daydreamed for ${duration((Date.now() - started) / 1000)}.`)
  }
}
