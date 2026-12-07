import { Args, Flags } from '@oclif/core'
import { oneOf, type RequestBody } from '../../api/requests.js'
import { domainRedirectValues, domainVerificationMethodValues } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { booleanFlag, cli } from '@laravel/baton/oclif'
import { resolveDomain } from '../../core/resolve-domain.js'
import { DomainModel } from '../../models/domain.js'
import type { Domain } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { CloudError } from '../../core/errors.js'

type Body = RequestBody<'/domains/{domain}', 'patch'>

const METHODS = [
  {
    value: 'pre_verification',
    label: 'Pre-verification (TXT before domain is pointed to environment)',
  },
  { value: 'real_time', label: 'Real-time (domain must already point to environment)' },
]

/**
 * `none` is ours: on an update the API reads `null` as "no www. subdomain", which a flag cannot
 * spell. It is sent as `null`, never left out, since leaving it out keeps the current redirect.
 */
const NO_WWW = 'none'

const REDIRECTS = [
  { value: 'www_to_root', label: 'Redirect www to root' },
  { value: 'root_to_www', label: 'Redirect non-www to www' },
  { value: NO_WWW, label: 'No www subdomain' },
]

/** Everything this command can change, in the order it offers them. */
const FIELDS = [
  {
    key: 'verification_method',
    flag: 'verification-method',
    label: 'Verification method',
    // The domain doesn't report the method it was verified with.
    was: () => null,
    ask: (ui: Ui, _domain: Domain, current: string | undefined) =>
      ui.select({
        label: 'Verification method',
        options: METHODS,
        defaultValue: current ?? 'pre_verification',
      }),
    write: (body: Body, answer: string) => {
      body.verification_method = narrow(
        'verification method',
        domainVerificationMethodValues,
        answer,
      )
    },
  },
  {
    key: 'www_redirect',
    flag: 'www-redirect',
    label: 'Redirect strategy',
    was: (domain: Domain) => domain.redirect ?? NO_WWW,
    ask: (ui: Ui, domain: Domain, current: string | undefined) =>
      ui.select({
        label: 'Redirect strategy',
        options: REDIRECTS,
        defaultValue: current ?? domain.redirect ?? NO_WWW,
      }),
    write: (body: Body, answer: string) => {
      body.www_redirect =
        answer === NO_WWW ? null : narrow('www redirect', domainRedirectValues, answer)
    },
  },
  {
    key: 'wildcard_enabled',
    flag: 'wildcard-enabled',
    label: 'Wildcard enabled',
    was: (domain: Domain) => String(domain.wildcardEnabled),
    ask: async (ui: Ui, domain: Domain, current: string | undefined) =>
      String(
        await ui.confirm({
          label: 'Enable wildcard?',
          defaultValue: current === undefined ? domain.wildcardEnabled : current === 'true',
        }),
      ),
    write: (body: Body, answer: string) => {
      body.wildcard_enabled = answer === 'true'
    },
  },
] as const

export default class DomainUpdate extends CloudCommand {
  static override description = 'Update a domain'

  static override args = {
    domain: Args.string({ description: 'The domain ID or name' }),
  }

  static override examples = cli(
    'domain:update',
    'domain:update example.com --verification-method=real_time',
    'domain:update example.com --www-redirect=root_to_www',
    'domain:update example.com --wildcard-enabled',
  )

  static override flags = {
    'verification-method': Flags.string({
      description: `Verification method (${domainVerificationMethodValues.join(', ')})`,
    }),
    'www-redirect': Flags.string({
      description: `The www redirect, or ${NO_WWW} for no www subdomain (${[...domainRedirectValues, NO_WWW].join(', ')})`,
    }),
    'wildcard-enabled': booleanFlag({
      description: 'Also accept traffic for every subdomain (*.example.com)',
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = DomainModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DomainUpdate)
    const { ui, client, context } = await this.begin('Update Domain', flags)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const domain = await resolveDomain(context, args.domain)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag]

      if (typeof passed === 'string') {
        ui.change(field.label, field.was(domain), passed)
      }
    }

    await this.confirmUpdate(ui, 'domain', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        field.write(
          body,
          await form.field<string>(field.key, {
            flag: field.flag,
            prompt: (current) => field.ask(ui, domain, current),
          }),
        )
      }

      await ui.spin('Updating domain...', () =>
        client.PATCH('/domains/{domain}', {
          params: { path: { domain: domain.id } },
          body,
        }),
      )

      // Outside the spinner above: the resolver mounts one of its own, and two live views fight
      // over the same lines.
      return resolveDomain({ client, ui, interactive: false }, domain.id, { announce: false })
    })

    this.respond(updated)

    ui.success(`Domain \`${updated.name}\` updated.`)
  }
}

/** A flag or a prompt hands back a string; the API takes one of a fixed list. */
function narrow<T extends string>(label: string, allowed: readonly T[], value: string): T {
  const narrowed = oneOf(allowed, value)

  if (narrowed === undefined) {
    throw new CloudError(`Unknown ${label} [${value}]. Use one of: ${allowed.join(', ')}.`)
  }

  return narrowed
}
