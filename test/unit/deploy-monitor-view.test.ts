import { renderView } from '@laravel/baton/testing'
import { expect, it, onTestFinished } from 'vite-plus/test'
import { deployMonitor } from '../../src/ui/views/deploy-monitor.js'
import { line } from '../../src/ui/views/line.js'

it('keeps a commit message with a body to one row, so each frame erases the last', async () => {
  const rendered = renderView(
    deployMonitor({
      poll: () =>
        Promise.resolve({
          state: 'running',
          deployment: {
            id: 'depl-1',
            title: 'Fix the queue\n\nThe worker stopped after one job.',
            author: 'Taylor',
            status: 'Building',
            startedAt: null,
          },
        }),
    }),
    { columns: 80 },
  )

  onTestFinished(() => rendered.stop())
  await new Promise((resolve) => setTimeout(resolve, 50))

  const rows = rendered.frame().trimEnd().split('\n')

  expect(rows).toHaveLength(5)
  expect(rows[1]).toContain('Deploying Fix the queue by Taylor')
})

it.each(['one\ntwo', 'one\r\n\r\ntwo', 'one\n\n  two'])('draws %j on one row', (text) => {
  expect(line([text], 80)).toBe('one two')
  expect(line([[text, {}]], 5)).toBe('one …')
})
