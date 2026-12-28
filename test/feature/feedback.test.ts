import { describe, expect, it } from 'vite-plus/test'
import { ORGANIZATION } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const SENT = { ...ORGANIZATION, 'POST /feedback': {} }

describe('feedback', () => {
  it('sends a message alone, as feedback', async () => {
    const run = await runCloud(['feedback', 'The logs were empty.'], SENT)

    succeeded(run)
    expect(run.to('POST /feedback')[0]?.body).toEqual({
      type: 'feedback',
      message: 'The logs were empty.',
    })
    expect(run.payload).toEqual({ sent: true })
  })

  it('sends a question about a command and an environment', async () => {
    const run = await runCloud(
      [
        'feedback',
        'How do I rotate a bucket key?',
        '--type=question',
        '--tool=bucket-key:update',
        '--environment=env-1',
      ],
      SENT,
    )

    succeeded(run)
    expect(run.to('POST /feedback')[0]?.body).toEqual({
      type: 'question',
      message: 'How do I rotate a bucket key?',
      tool: 'bucket-key:update',
      environment_id: 'env-1',
    })
  })

  it('refuses an unknown type before sending anything', async () => {
    const run = await runCloud(['feedback', 'Hi', '--type=bug'], SENT)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--type must be one of: feedback, question')
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.to('POST /feedback')).toHaveLength(0)
  })

  it('needs a message when nobody can be asked', async () => {
    const run = await runCloud(['feedback'], SENT)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /feedback')).toHaveLength(0)
  })

  it('explains the daily limit and when to try again', async () => {
    const run = await runCloud(['feedback', 'Hi'], {
      ...ORGANIZATION,
      'POST /feedback': {
        status: 429,
        body: { message: 'Too Many Attempts.' },
        headers: { 'Retry-After': '7260' },
      },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe(
      'Feedback is limited to 20 submissions a day for each organization and each user, and that limit has been reached. Try again in 2 hours 1 minute.',
    )
  })

  it('says tomorrow when the limit names no time', async () => {
    const run = await runCloud(['feedback', 'Hi'], {
      ...ORGANIZATION,
      'POST /feedback': { status: 429, body: { message: 'Too Many Attempts.' } },
    })

    expect(run.error?.message).toContain('Try again tomorrow.')
  })

  it('reports any other refusal as the API words it, not as the daily limit', async () => {
    const run = await runCloud(['feedback', 'Hi'], {
      ...ORGANIZATION,
      'POST /feedback': {
        status: 422,
        body: {
          message: 'The message field must be at least 3 characters.',
          errors: { message: ['The message field must be at least 3 characters.'] },
        },
      },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('at least 3 characters')
    expect(run.stderr).not.toContain('20 submissions a day')
  })
})
