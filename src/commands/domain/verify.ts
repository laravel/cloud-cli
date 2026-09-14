import { Args } from '@oclif/core'
import { CloudApiError } from '../../api/errors.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CommandExit } from '../../core/errors.js'
import { EXIT_CODES } from '../../core/exit-codes.js'
import { resolveDomain } from '../../core/resolve-domain.js'
import { DomainModel } from '../../models/domain.js'

export default class DomainVerify extends CloudCommand {
  static override description = 'Verify domain DNS records are properly set up'

  static override args = {
    domain: Args.string({ description: 'The domain ID' }),
  }

  static override examples = [
    '<%= config.bin %> domain:verify',
    '<%= config.bin %> domain:verify example.com',
  ]

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainVerify)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Verifying Domain')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const domain = await resolveDomain(context, args.domain)

    try {
      const verified = await ui.spin('Verifying domain...', async () => {
        const { data } = await client.POST('/domains/{domain}/verify', {
          params: { path: { domain: domain.id } },
        })

        return data === undefined ? domain : DomainModel.fromResource(data.data)
      })

      this.emitJsonAndExit(verified)

      ui.success(`Domain verification request completed: ${verified.name}`)
      ui.outro()
    } catch (error) {
      // A domain whose DNS is not ready yet is an ordinary outcome, not a crash.
      if (!(error instanceof CloudApiError)) {
        throw error
      }

      ui.error(`Failed to verify domain: ${error.message}`)

      throw new CommandExit(EXIT_CODES.failure)
    }
  }
}
