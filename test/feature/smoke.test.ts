import { describe, expect, it } from 'vite-plus/test'
import { many, ORGANIZATION, res } from '../helpers/fixtures.js'
import { COMMANDS } from '../../src/index.js'
import { runCloud, sourceConfig, succeeded } from '../helpers/run-cloud.js'

/**
 * That the harness reaches a command at all, and reaches it in `src`.
 *
 * `package.json` points oclif at `dist/index.js`, and `sourceConfig` swaps in the commands Vite
 * imported from `src` through a field oclif keeps private. If oclif ever stops reading it, the
 * harness tests the last build without a word and every other test is worthless, so it is
 * asserted before anything else.
 */

const CACHE = res('caches', 'cache-1', {
  type: 'valkey',
  name: 'sessions',
  status: 'running',
  region: 'us-east-2',
  size: 'valkey-flex-250mb',
})

describe('the harness', () => {
  it('loads commands from src, not the last build', async () => {
    const config = await sourceConfig()

    // The same object, not an equal one: `dist` holds a class of the same name and shape.
    expect(await config.findCommand('cache:list')?.load()).toBe(COMMANDS['cache:list'])
  })

  it('runs a command against the stub and gets the mapped model back', async () => {
    const run = await runCloud(['cache:list'], { ...ORGANIZATION, 'GET /caches': many([CACHE]) })

    succeeded(run)
    expect(run.unmatched).toEqual([])
    expect(run.payload).toEqual([
      {
        id: 'cache-1',
        type: 'valkey',
        name: 'sessions',
        status: 'running',
        region: 'us-east-2',
        clusterId: null,
        size: 'valkey-flex-250mb',
        autoUpgradeEnabled: false,
        isPublic: false,
        publicAccessStatus: null,
        usesHibernation: false,
        hibernationTimeout: null,
        evictionPolicy: null,
        createdAt: null,
        connection: {},
        environmentIds: [],
      },
    ])
  })

  it('serves the `/api` prefix the client adds, and sends the token', async () => {
    const run = await runCloud(['cache:list'], { ...ORGANIZATION, 'GET /caches': many([]) })

    const request = run.to('GET /caches')[0]

    expect(request?.path).toBe('/caches')
    expect(request?.headers.authorization).toBe('Bearer test-token')
  })

  it('fails the run when no route answered, rather than reporting an empty resource', async () => {
    const run = await runCloud(['cache:list'], ORGANIZATION)

    expect(run.exitCode).not.toBe(0)
    expect(run.unmatched.map((request) => request.path)).toEqual(['/caches'])
  })
})
