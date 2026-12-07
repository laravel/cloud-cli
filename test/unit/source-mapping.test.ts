import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Config } from '@oclif/core'
import { describe, expect, it } from 'vite-plus/test'

/**
 * `pnpm dev` runs `src` only because oclif maps `commands.target` back through `tsconfig.json`.
 * When registering tsx fails, oclif falls back to `dist` without a word: tsx 4.23.15 did exactly
 * that. The feature tests no longer go through this lookup (`sourceConfig` in `run-cloud.ts`), so
 * this is what still notices.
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
