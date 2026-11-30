import { Args, Flags } from '@oclif/core'
import { CloudApiError } from '../api/errors.js'
import { oneOf } from '../api/requests.js'
import { agentFeedbackTypeValues as TYPES } from '../api/schema.js'
import { CloudCommand } from '../core/cloud-command.js'
import { CloudError } from '../core/errors.js'
import { cli } from '@laravel/baton/oclif'

const MAXIMUM_LENGTH = 4000

export default class Feedback extends CloudCommand {
  static override description =
    'Tell the Laravel Cloud team what got in your way, or ask a question the docs could not answer'

  static override examples = cli(
    'feedback',
    'feedback "deploy:monitor stopped watching while the build was still running" --tool=deploy:monitor',
    'feedback "How do I run a worker on its own cluster?" --type=question',
  )

  static override args = {
    message: Args.string({
      description:
        'What got in the way (a wrong result, a confusing error, a docs gap, a missing endpoint), or the question',
    }),
  }

  static override flags = {
    type: Flags.string({
      description: 'feedback (a problem) or question (something the docs and CLI could not answer)',
    }),
    tool: Flags.string({
      description: 'The CLI command, API endpoint or MCP tool it is about, such as deploy:monitor',
    }),
    environment: Flags.string({ description: 'The ID of the environment it is about' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Feedback)
    const { ui, client } = await this.begin('Feedback', flags)

    const form = this.form(ui, { flags, args })

    await form.submit(async () => {
      const chosen = await form.field<string>('type', {
        prompt: (current) =>
          ui.select({
            label: 'What kind of feedback is this?',
            options: [
              { value: 'feedback', label: 'Something got in the way' },
              { value: 'question', label: 'A question the docs and CLI could not answer' },
            ],
            defaultValue: current ?? 'feedback',
          }),
        fallback: () => 'feedback',
      })

      const type = oneOf(TYPES, chosen)

      if (type === undefined) {
        throw new CloudError(`--type must be one of: ${TYPES.join(', ')}.`, {
          code: 'invalid_usage',
        })
      }

      const message = await form.field<string>('message', {
        prompt: (current) =>
          ui.textarea({
            label: type === 'question' ? 'What is your question?' : 'What got in the way?',
            defaultValue: current ?? '',
            required: true,
            validate: (value) =>
              value.length > MAXIMUM_LENGTH ? 'Keep it under 4,000 characters.' : undefined,
          }),
      })

      const tool = await form.field<string>('tool', {
        prompt: (current) =>
          ui.text({
            label: 'Which command is it about?',
            placeholder: 'deploy:monitor',
            defaultValue: current ?? '',
            hint: 'Optional. A CLI command, API endpoint or MCP tool.',
          }),
        fallback: () => '',
      })

      form.declare('environment_id')

      await ui.spin('Sending feedback...', () =>
        limited(() =>
          client.POST('/feedback', {
            body: {
              type,
              message,
              ...(tool === '' ? {} : { tool }),
              ...(flags.environment === undefined ? {} : { environment_id: flags.environment }),
            },
          }),
        ),
      )
    })

    this.respond({ sent: true })

    ui.success('Thanks! Your feedback was sent to the Laravel Cloud team.')
  }
}

/** Twenty a day for each organization and each user; `Retry-After` says when the next one is. */
async function limited<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof CloudApiError) || error.status !== 429) {
      throw error
    }

    const wait = error.retryAfter === null ? '' : waitFor(error.retryAfter)

    throw new CloudError(
      `Feedback is limited to 20 submissions a day for each organization and each user, and that limit has been reached. ${wait === '' ? 'Try again tomorrow.' : `Try again in ${wait}.`}`,
    )
  }
}

/** The two largest units, which is as precise as a wait of hours needs to be. */
function waitFor(seconds: number): string {
  const parts = [
    [Math.floor(seconds / 3600), 'hour'],
    [Math.floor((seconds % 3600) / 60), 'minute'],
    [Math.floor(seconds % 60), 'second'],
  ] as const

  return parts
    .filter(([count]) => count > 0)
    .slice(0, 2)
    .map(([count, unit]) => `${count} ${unit}${count === 1 ? '' : 's'}`)
    .join(' ')
}
