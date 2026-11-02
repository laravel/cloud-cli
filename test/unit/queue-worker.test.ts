import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { detectProject } from '../../src/core/project.js'
import { dispatchesQueuedJobs, recommendedQueue } from '../../src/core/queue-worker.js'

function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cloud-queue-'))

  for (const [name, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), contents)
  }

  return root
}

const laravel = (packages: string[] = [], files: Record<string, string> = {}): string =>
  checkout({
    'composer.json': JSON.stringify({
      require: Object.fromEntries(['laravel/framework', ...packages].map((name) => [name, '*'])),
    }),
    ...files,
  })

describe('dispatchesQueuedJobs', () => {
  it('looks only at the app directory, nested folders included', async () => {
    const vendorOnly = laravel([], {
      'vendor/laravel/framework/Job.php': '<?php class Job implements ShouldQueue {}',
    })

    expect(await dispatchesQueuedJobs(vendorOnly)).toBe(false)

    mkdirSync(join(vendorOnly, 'app/Jobs/Billing'), { recursive: true })
    writeFileSync(
      join(vendorOnly, 'app/Jobs/Billing/SendInvoice.php'),
      '<?php class SendInvoice implements ShouldQueue {}',
    )

    expect(await dispatchesQueuedJobs(vendorOnly)).toBe(true)
  })

  it('finds nothing without an app directory', async () => {
    expect(await dispatchesQueuedJobs(checkout({}))).toBe(false)
  })
})

describe('recommendedQueue', () => {
  const recommend = async (root: string) => {
    const project = await detectProject(root)

    if (project === null) {
      throw new Error('no project')
    }

    return recommendedQueue(project)
  }

  it('follows the driver the app is set up for', async () => {
    expect(await recommend(laravel([], { '.env.example': 'QUEUE_CONNECTION=database\n' }))).toBe(
      'worker',
    )
    expect(await recommend(laravel())).toBe('worker')
    expect(await recommend(laravel([], { '.env.example': 'QUEUE_CONNECTION=sqs\n' }))).toBe(
      'managed',
    )
    expect(await recommend(laravel(['aws/aws-sdk-php']))).toBe('managed')
  })

  it('prefers Horizon over everything, and .env over .env.example', async () => {
    expect(
      await recommend(
        laravel(['laravel/horizon', 'aws/aws-sdk-php'], { '.env': 'QUEUE_CONNECTION=sqs\n' }),
      ),
    ).toBe('horizon')
    expect(
      await recommend(
        laravel([], {
          '.env': 'QUEUE_CONNECTION=database\n',
          '.env.example': 'QUEUE_CONNECTION=sqs\n',
        }),
      ),
    ).toBe('worker')
  })
})
