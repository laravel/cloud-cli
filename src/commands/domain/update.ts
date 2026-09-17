import { Args, Flags } from '@oclif/core'
import type { DomainVerificationMethod } from '../../api/requests.js'
import { oneOf } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDomain } from '../../core/resolve-domain.js'
import { DomainModel } from '../../models/domain.js'

const METHODS: { value: DomainVerificationMethod; label: string }[] = [
  {
    value: 'pre_verification',
    label: 'Pre-verification (TXT before domain is pointed to environment)',
  },
  { value: 'real_time', label: 'Real-time (domain must already point to environment)' },
]

export default class DomainUpdate extends CloudCommand {
  static override description = 'Update a domain'

  static override args = {
    domain: Args.string({ description: 'The domain ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> domain:update',
    '<%= config.bin %> domain:update example.com --verification-method=real_time',
  ]

  static override flags = {
    'verification-method': Flags.string({
      description: 'Verification method (pre_verification or real_time)',
    }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating Domain')

    const client = await this.client(ui)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const domain = await resolveDomain({ client, ui, interactive: this.isInteractive }, args.domain)

    const passed = given['verification-method']

    if (typeof passed === 'string') {
      this.reportChange(ui, 'Verification method', null, passed)
    }

    // One field, so there is nothing to choose between and no multiselect to choose it in.
    await this.confirmUpdate(ui, 'domain', typeof passed === 'string')

    const updated = await form.submit(async () => {
      const method = await form.field<string>('verification_method', {
        prompt: (current) =>
          ui.select({
            label: 'Verification method',
            options: METHODS,
            defaultValue: current ?? 'pre_verification',
          }),
      })

      const chosen = oneOf(
        METHODS.map((option) => option.value),
        method,
      )

      if (chosen === undefined) {
        this.failAndExit(
          `Unknown verification method [${method}]. Use one of: ${METHODS.map((option) => option.value).join(', ')}.`,
        )
      }

      await ui.spin('Updating domain...', () =>
        client.PATCH('/domains/{domain}', {
          params: { path: { domain: domain.id } },
          body: { verification_method: chosen },
        }),
      )

      // Outside the spinner above: the resolver mounts one of its own, and two live views fight
      // over the same lines.
      return resolveDomain({ client, ui, interactive: false }, domain.id, { announce: false })
    })

    this.emitJsonAndExit(updated)

    ui.success(`Domain \`${updated.name}\` updated.`)
  }
}
