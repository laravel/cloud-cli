import { Args, Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { writeWarningJson } from '@laravel/baton/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { neededPackage, requirePackage } from '../../core/composer.js'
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
import { cloud } from '../../core/laravel-cli.js'

type Body = RequestBody<'/environments/{environment}/resend', 'post'>

/** Cloud sets these from the integration, and removes any copies from the environment's own. */
const INJECTED_VARIABLES = ['RESEND_API_KEY', 'MAIL_MAILER', 'MAIL_FROM_ADDRESS', 'MAIL_FROM_NAME']

/**
 * Only Laravel needs a package: every other stack reads `RESEND_API_KEY` itself. Resend's Laravel
 * package is what the docs install; the bare SDK also works with Laravel's own transport.
 */
const RESEND_PACKAGES = { laravel: ['resend/resend-laravel', 'resend/resend-php'] } as const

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
      const current = sender(environment.resend)
      const sendingAs = current === null ? '' : `, sending as \`${current}\``

      throw new CloudError(
        `Resend is already attached to \`${environment.name}\`${sendingAs}. Change the sender with \`${cloud()} resend:update\`.`,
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

          return EnvironmentModel.fromResource(sameResource(data.data), data.included)
        }),
      )
    })

    const missingPackage = await neededPackage(RESEND_PACKAGES)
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
      ...(missingPackage !== null && !this.isInteractive
        ? [
            `Laravel needs the ${missingPackage} package to send through Resend. Run \`composer require ${missingPackage}\`, then deploy.`,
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

    if (missingPackage !== null) {
      await offerToInstallPackage(ui, missingPackage)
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
async function offerToInstallPackage(ui: Ui, name: string): Promise<void> {
  ui.warning(`Laravel needs the \`${name}\` package to send through Resend.`)

  if (!(await ui.confirm({ label: `Install \`${name}\` now?` }))) {
    return
  }

  try {
    await ui.spin(`Installing \`${name}\`...`, () => requirePackage(name))
  } catch {
    ui.error(`Could not install \`${name}\`. Run \`composer require ${name}\`.`)

    return
  }

  ui.info(`Commit and deploy to start sending.`)
}
