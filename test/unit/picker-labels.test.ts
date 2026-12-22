import { expect, it } from 'vite-plus/test'
import type { ResolverContext } from '../../src/core/resolvers.js'
import { resolveDeployment } from '../../src/core/resolve-deployment.js'
import type { Environment } from '../../src/models/types.js'
import { oneLine } from '../../src/core/format.js'
import CommandRun from '../../src/commands/command/run.js'

type Option = { value: string; label: string }

/** A context whose list is `data`, and whose picker records its options and takes the first. */
function picking(data: unknown[]): { context: ResolverContext; offered: Option[] } {
  const offered: Option[] = []

  const context = {
    interactive: true,
    client: { GET: () => Promise.resolve({ data: { data } }) },
    ui: {
      spin: (_label: string, work: () => unknown) => work(),
      select: ({ options }: { options: Option[] }) => {
        offered.push(...options)

        return Promise.resolve(options[0]?.value)
      },
    },
  } as unknown as ResolverContext

  return { context, offered }
}

const environment = { id: 'env-1' } as Environment

it('labels a deployment on one line when its commit subject is short', async () => {
  const { context, offered } = picking(
    ['depl-1', 'depl-2'].map((id) => ({
      id,
      type: 'deployments',
      attributes: { commit_message: 'Fix\n\nThe body' },
    })),
  )

  await resolveDeployment(context, undefined, { environment, announce: false })

  expect(offered).toHaveLength(2)
  expect(offered[0]?.label).toContain('(Fix The bo)')
})

it('labels a multi-line command on one line and still answers with the original', async () => {
  const command = 'php artisan tinker \\\n  --execute="1"'
  const { context, offered } = picking([
    { id: 'comm-1', type: 'commands', attributes: { command } },
  ])

  class Exposed extends CommandRun {
    static readonly opening = (from: ResolverContext): Promise<string> =>
      CommandRun.prototype['openingValue'].call(Exposed.prototype, from, environment, true, '')
  }

  expect(await Exposed.opening(context)).toBe(command)
  expect(offered[0]?.label).toBe('php artisan tinker \\ --execute="1"')
})

it('leaves text with no line break alone', () => {
  expect(oneLine('Fix  the queue')).toBe('Fix  the queue')
})
