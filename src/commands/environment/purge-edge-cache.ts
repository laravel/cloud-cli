import { Args, Flags } from '@oclif/core'
import { oneOf, type RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { EnvironmentModel } from '../../models/environment.js'
import { CloudError } from '../../core/errors.js'

type Body = RequestBody<'/environments/{environment}/purge-edge-cache', 'post'>

const SCOPES = ['path', 'prefix', 'tag'] as const

type Scope = (typeof SCOPES)[number]

/** How each scope is offered and asked for. The API takes one at a time, or none for everything. */
const ASK: Record<
  Scope,
  { option: string; label: string; placeholder: string; hint?: string; done: string }
> = {
  path: { option: 'One path', label: 'Path', placeholder: '/blog/hello-world', done: '' },
  prefix: {
    option: 'Everything under a path',
    label: 'Path prefix',
    placeholder: '/blog/',
    done: 'everything under ',
  },
  tag: {
    option: 'A cache tag',
    label: 'Cache tag',
    placeholder: 'blog-posts',
    hint: 'Needs a dedicated edge network.',
    done: 'tag ',
  },
}

export default class EnvironmentPurgeEdgeCache extends CloudCommand {
  static override description = "Purge an environment's edge cache, or part of it"

  static override aliases = ['env:purge-edge-cache']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'environment:purge-edge-cache production',
    'environment:purge-edge-cache production --prefix=/blog/',
  )

  static override flags = {
    path: Flags.string({ description: 'Purge one path, such as /blog/hello-world' }),
    prefix: Flags.string({ description: 'Purge every path under a prefix, such as /blog/' }),
    tag: Flags.string({
      description: 'Purge a Cache-Tag value (dedicated edge networks only)',
    }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentPurgeEdgeCache)
    const { ui, client, context } = await this.begin('Purge Edge Cache', flags)
    const form = this.form(ui, { flags, args })

    const given = SCOPES.filter((scope) => (flags[scope] ?? '') !== '')

    if (given.length > 1) {
      throw new CloudError('Pass only one of --path, --prefix, or --tag.')
    }

    const environment = await resolveEnvironment(context, args.environment)

    // No flag with nobody to ask is everything, which is also what the API does with no body.
    const scope: Scope | 'everything' =
      given[0] ??
      (this.isInteractive
        ? (oneOf(
            SCOPES,
            await ui.select({
              label: 'What do you want to purge?',
              options: [
                { value: 'everything', label: 'Everything' },
                ...SCOPES.map((value) => ({ value, label: ASK[value].option })),
              ],
            }),
          ) ?? 'everything')
        : 'everything')

    const body: Body = {}
    let purged = ''

    const updated = await form.submit(async () => {
      if (scope !== 'everything') {
        purged = await form.field<string>(scope, {
          prompt: (current) =>
            ui.text({
              label: ASK[scope].label,
              placeholder: ASK[scope].placeholder,
              ...(current === undefined ? {} : { defaultValue: current }),
              ...(ASK[scope].hint === undefined ? {} : { hint: ASK[scope].hint }),
              required: true,
              validate: (value) =>
                scope !== 'tag' && !value.startsWith('/') ? 'Start the path with a /.' : undefined,
            }),
        })
        body[scope] = purged
      }

      return ui.spin('Purging edge cache...', async () => {
        await client.POST('/environments/{environment}/purge-edge-cache', {
          params: { path: { environment: environment.id } },
          body,
        })

        return resolveEnvironment({ client, ui, interactive: false }, environment.id, {
          announce: false,
        })
      })
    })

    this.respond(updated)

    // Queued, not done: the purge runs as a job, and Cloud drops a repeat of the same purge within
    // a minute while still answering 200. "Purged" would claim more than is known.
    const target = scope === 'everything' ? 'everything' : `${ASK[scope].done}\`${purged}\``

    ui.success(`Edge cache purge of ${target} for \`${environment.name}\` queued.`)
  }
}
