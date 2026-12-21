import { describe, expect, it } from 'vite-plus/test'
import { application, environment, many, one, ORGANIZATION, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

/**
 * A code execution is not a command: separate resource, separate endpoints, and neither is in the
 * public spec, so `src/api/undocumented.ts` declares them by hand. The resource notably carries
 * **no `code`**.
 */
const execution = (attributes: Record<string, unknown> = {}) =>
  res('code_executions', 'cexe-1', {
    output: null,
    status: 'command.running',
    exit_code: null,
    failure_reason: null,
    started_at: '2026-01-02T03:04:00.000000Z',
    finished_at: null,
    created_at: '2026-01-02T03:04:00.000000Z',
    ...attributes,
  })

const READ = {
  ...ORGANIZATION,
  'GET /applications': many([application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
}

describe('tinker --no-interaction', () => {
  it('sends the snippet and reports what it printed', async () => {
    const run = await runCloud(['tinker', 'env-1', '--code=User::count()'], {
      ...READ,
      'POST /environments/{environment}/code-executions': one(execution()),
      'GET /code-executions/{codeExecution}': one(
        execution({ output: '= 42', status: 'command.success', exit_code: 0 }),
      ),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/code-executions')[0]?.body).toEqual({
      code: 'User::count()',
    })

    // `code` is filled in by the command: the resource has no such attribute, so anything reading
    // it off the response would publish an empty string.
    expect(run.json.at(-1)).toMatchObject({
      id: 'cexe-1',
      code: 'User::count()',
      status: 'command.success',
      output: '= 42',
      exitCode: 0,
    })
  }, 20_000)

  it('exits non-zero when the snippet did', async () => {
    const run = await runCloud(['tinker', 'env-1', '--code=throw new Exception()'], {
      ...READ,
      'POST /environments/{environment}/code-executions': one(execution()),
      'GET /code-executions/{codeExecution}': one(
        execution({ output: 'Uncaught Exception', status: 'command.failure', exit_code: 255 }),
      ),
    })

    expect(run.exitCode).toBe(1)
    expect(run.json.at(-1)).toMatchObject({ exitCode: 255, status: 'command.failure' })
  }, 20_000)

  it('exits non-zero when the execution failed with no exit code', async () => {
    // A failure Cloud reports by reason alone — the snippet never got to exit.
    const run = await runCloud(['tinker', 'env-1', '--code=sleep(999)'], {
      ...READ,
      'POST /environments/{environment}/code-executions': one(execution()),
      'GET /code-executions/{codeExecution}': one(
        execution({ status: 'command.failure', exit_code: null, failure_reason: 'Timed out.' }),
      ),
    })

    expect(run.exitCode).toBe(1)
    expect(run.json.at(-1)).toMatchObject({
      status: 'command.failure',
      failureReason: 'Timed out.',
    })
  }, 20_000)

  it('stops once the execution is finished, even with nothing printed', async () => {
    // Waiting for `output` to stop being null would hang here: it stays null until the log file
    // exists, so a snippet that finished having printed nothing would run to the timeout. The
    // status is what says it is over.
    const run = await runCloud(['tinker', 'env-1', '--code=$x = 1;', '--timeout=5'], {
      ...READ,
      'POST /environments/{environment}/code-executions': one(execution()),
      'GET /code-executions/{codeExecution}': one(
        execution({ output: null, status: 'command.success', exit_code: 0 }),
      ),
    })

    succeeded(run)
    expect(run.json.at(-1)).toMatchObject({ status: 'command.success', output: null })
  }, 20_000)

  it('prints one line per status change while it waits, not one per poll', async () => {
    let polls = 0

    const run = await runCloud(['tinker', 'env-1', '--code=sleep(1);'], {
      ...READ,
      'POST /environments/{environment}/code-executions': one(execution()),
      'GET /code-executions/{codeExecution}': () =>
        one(
          polls++ < 2
            ? execution()
            : execution({ output: '= null', status: 'command.success', exit_code: 0 }),
        ),
    })

    succeeded(run)
    expect(run.to('GET /code-executions/{codeExecution}')).toHaveLength(3)
    expect(run.json).toEqual([
      { code_execution_id: 'cexe-1', status: 'command.running', message: 'Running' },
      { code_execution_id: 'cexe-1', status: 'command.success', message: 'Success' },
      expect.objectContaining({ id: 'cexe-1', status: 'command.success', output: '= null' }),
    ])
  }, 20_000)

  it('refuses an environment that does not run PHP, before sending anything', async () => {
    const run = await runCloud(['tinker', 'env-1', '--code=1'], {
      ...READ,
      'GET /environments/{environment}': one(
        environment({ language: 'ruby', framework: 'rails' }),
        [application()],
      ),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('runs Ruby')
    expect(run.error?.message).toContain('command:run')
    expect(run.to('POST /environments/{environment}/code-executions')).toHaveLength(0)
  })

  it('has nothing to run without --code', async () => {
    const run = await runCloud(['tinker', 'env-1'], READ)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--code')
    expect(run.to('POST /environments/{environment}/code-executions')).toHaveLength(0)
  })
})
