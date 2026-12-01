import { describe, expect, it } from 'vite-plus/test'
import { many, ORGANIZATION, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

/**
 * That the harness reaches a command at all, and reaches it in `src`.
 *
 * `oclif.manifest.json` points `commands.target` at `dist/index.js`, and oclif maps that back
 * through `rootDirs`/`outDir` when it believes it is running from source — the same mapping
 * `pnpm dev` relies on. If this ever starts testing the last build instead, the failure is silent
 * and every other test in here is worthless, so it is asserted before anything else.
 */

const CACHE = res('caches', 'cache-1', {
  type: 'valkey',
  name: 'sessions',
  status: 'running',
  region: 'us-east-2',
  size: 'valkey-flex-250mb',
})

describe('the harness', () => {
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
