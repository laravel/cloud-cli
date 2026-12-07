import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Config } from '@oclif/core'
import { describe, expect, it } from 'vite-plus/test'

/**
 * Feature tests and `pnpm dev` run `src` only because oclif maps `commands.target` back through
 * `tsconfig.json`. When registering tsx fails, oclif falls back to `dist` without a word, and every
 * test then checks the last build: tsx 4.23.15 did exactly that, and a thrown error in a command
 * still passed its tests.
 */
describe('oclif source mapping', () => {
  it('resolves the command target to src, not dist', async () => {
    // ts-path is not in @oclif/core's exports map; an absolute require reaches it anyway.
    const require = createRequire(import.meta.url)
    const core = require.resolve('@oclif/core')
    const { tsPath } = require(join(core, '../config/ts-path.js')) as {
      tsPath: (root: string, orig: string, plugin: unknown) => Promise<string>
    }

    const config = await Config.load(process.cwd())

    expect(await tsPath(config.root, './dist/index.js', config.plugins.get(config.name))).toBe(
      join(config.root, 'src/index'),
    )
  })
})
