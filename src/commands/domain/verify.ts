import { Args } from '@oclif/core'
import { CloudApiError } from '../../api/errors.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { cli } from '@laravel/baton/oclif'
import { EXIT_CODES } from '@laravel/baton/core'
import { resolveDomain } from '../../core/resolve-domain.js'
import { DomainModel } from '../../models/domain.js'

export default class DomainVerify extends CloudCommand {
  static override description = 'Verify domain DNS records are properly set up'

  static override args = {
    domain: Args.string({ description: 'The domain ID' }),
  }

  static override examples = cli('domain:verify', 'domain:verify example.com')

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainVerify)
    const { ui, client, context } = await this.begin('Verify Domain', flags)
    const domain = await resolveDomain(context, args.domain)

    try {
      const verified = await ui.spin('Verifying domain...', async () => {
        const { data } = await client.POST('/domains/{domain}/verify', {
          params: { path: { domain: domain.id } },
        })

        return data === undefined ? domain : DomainModel.fromResource(data.data)
      })

      this.respond(verified)

      ui.success(`Domain \`${verified.name}\` verification requested.`)
    } catch (error) {
      // A domain whose DNS is not ready yet is an ordinary outcome, not a crash.
      if (!(error instanceof CloudApiError)) {
        throw error
      }

      throw new CloudError(`Could not verify the domain: ${error.message}`, {
        cause: error,
        exitCode: EXIT_CODES.failure,
      })
    }
  }
}
