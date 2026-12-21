import { readPipedInput } from '@laravel/baton/core'
import { CloudError } from './errors.js'

/**
 * A value piped to STDIN. Without `--<flag>` the pipe is a guess Baton gives up on after a moment;
 * with it, the command waits however long the writer takes (`op read` waits on Touch ID), and
 * nothing arriving is an error rather than a missing answer.
 */
export async function pipedInput(
  flag: string,
  expected: boolean | undefined,
): Promise<string | undefined> {
  const piped = await readPipedInput({ wait: expected === true })

  if (expected === true && piped === null) {
    throw new CloudError(`Nothing was piped to STDIN for \`--${flag}\`.`, {
      code: 'validation_failed',
    })
  }

  return piped ?? undefined
}
