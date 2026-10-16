import { Args, Flags } from '@oclif/core'
import { writeWarningJson } from '@laravel/nib/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/nib/oclif'
import { lacksPackage, requirePackage } from '../../core/composer.js'
import {
  fetchSendingKeys,
  resolveResendEnvironment,
  senderFields,
  verifiedSendingDomains,
  whenResendIsAvailable,
} from '../../core/resend.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { CloudError } from '../../core/errors.js'
import { EnvironmentModel, sender } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type Body = RequestBody<'/environments/{environment}/resend', 'post'>

/** Cloud sets these from the integration, and removes any copies from the environment's own. */
const INJECTED_VARIABLES = ['RESEND_API_KEY', 'MAIL_MAILER', 'MAIL_FROM_ADDRESS', 'MAIL_FROM_NAME']

const RESEND_PACKAGE = 'resend/resend-php'

export default class ResendAttach extends CloudCommand {
  static override description = 'Attach Resend to an environment so it can send email'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'resend:attach',
    'resend:attach production --from-address=hello@example.com --from-name="My App"',
  )

  static override flags = {
    'from-address': Flags.string({
      description: 'The sender address, on a verified sending domain',
    }),
    'from-name': Flags.string({
      description: 'The sender name (defaults to the application name)',
    }),
    'key-name': Flags.string({ description: 'A name for the new sending key' }),
    'reuse-key-id': Flags.string({
      description: 'Reuse this sending key instead of creating one (see resend:keys)',
    }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ResendAttach)
    const { ui, client, context } = await this.begin('Attach Resend', flags)
    const form = this.form(ui, { flags, args })

    const environment = await resolveResendEnvironment(context, args.environment, false)

    if (environment.resend !== null) {
      throw new CloudError(
        `Resend is already attached to \`${environment.name}\`, sending as \`${sender(environment.resend)}\`. Change the sender with \`cloud resend:update\`.`,
      )
    }

    const domains = await verifiedSendingDomains(context)

    const updated = await form.submit(async () => {
      const sending = await senderFields(form, context, domains, {
        address: undefined,
        name: environment.application?.name ?? environment.name,
      })

      const reuseKeyId = await form.field<string>('reuse_key_id', {
        prompt: (current) => selectSendingKey(context, environment, current),
        // Creating a key is the default, so nothing passed is a real answer.
        fallback: () => '',
      })

      const keyName = form.declare('key_name')

      const body: Body =
        reuseKeyId === ''
          ? {
              key_strategy: 'create',
              ...sending,
              ...(keyName === undefined ? {} : { key_name: keyName }),
            }
          : { key_strategy: 'reuse', ...sending, reuse_key_id: reuseKeyId }

      return ui.spin('Attaching Resend...', () =>
        whenResendIsAvailable(async () => {
          const { data } = await client.POST('/environments/{environment}/resend', {
            params: { path: { environment: environment.id } },
            body,
          })

          if (data === undefined) {
            throw new CloudError('Laravel Cloud did not return the updated environment.')
          }

          return EnvironmentModel.fromResource(data.data, data.included)
        }),
      )
    })

    const missingPackage = await lacksPackage(RESEND_PACKAGE)
    const replaced = INJECTED_VARIABLES.filter((key) =>
      environment.environmentVariables.some((variable) => variable.key === key),
    )

    // A script is told too: the payload below is the environment, and by itself it says nothing
    // about variables that were just removed from it.
    const warnings = [
      ...(replaced.length === 0
        ? []
        : [
            `Resend now sets ${INJECTED_VARIABLES.join(', ')}, so these were removed from the environment variables: ${replaced.join(', ')}.`,
          ]),
      ...(missingPackage && !this.isInteractive
        ? [
            `Laravel needs the ${RESEND_PACKAGE} package to send through Resend. Run \`composer require ${RESEND_PACKAGE}\`, then deploy.`,
          ]
        : []),
    ]

    for (const message of warnings) {
      if (this.jsonEnabled()) {
        writeWarningJson(message)
      } else {
        ui.warning(message)
      }
    }

    this.respond(updated)

    if (missingPackage) {
      await offerToInstallPackage(ui)
    }

    ui.success(`Resend attached to \`${updated.name}\`.`)
  }
}

async function selectSendingKey(
  context: ResolverContext,
  environment: Environment,
  current: string | undefined,
): Promise<string> {
  const { items: keys } = await whenResendIsAvailable(() =>
    context.ui.spin('Fetching sending keys...', () => fetchSendingKeys(context, environment.id)),
  )

  if (keys.length === 0) {
    return ''
  }

  return context.ui.select({
    label: 'Sending key',
    options: [
      { value: '', label: 'Create a new sending key' },
      ...keys.map((key) => ({
        value: key.id,
        label: `Reuse \`${key.name}\` (${key.environmentCount} environment${key.environmentCount === 1 ? '' : 's'})`,
      })),
    ],
    defaultValue: current ?? '',
  })
}

/**
 * Running `composer require` in someone's repository is not something to do unasked, so a run
 * with nobody there is only told. Resend is attached either way.
 */
async function offerToInstallPackage(ui: Ui): Promise<void> {
  ui.warning(`Laravel needs the \`${RESEND_PACKAGE}\` package to send through Resend.`)

  if (!(await ui.confirm({ label: `Install \`${RESEND_PACKAGE}\` now?` }))) {
    return
  }

  try {
    await ui.spin(`Installing \`${RESEND_PACKAGE}\`...`, () => requirePackage(RESEND_PACKAGE))
  } catch {
    ui.error(`Could not install \`${RESEND_PACKAGE}\`. Run \`composer require ${RESEND_PACKAGE}\`.`)

    return
  }

  ui.info(`Commit and deploy to start sending.`)
}
