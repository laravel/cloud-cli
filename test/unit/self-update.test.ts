import { describe, expect, it } from 'vite-plus/test'
import { installerFor, upgradeCommand } from '../../src/core/self-update.js'

/** Each pair is `process.argv[1]` and its real path, as seen on real installs. */
describe('installerFor', () => {
  it('reads Homebrew from the Cellar the bin links into', () => {
    expect(
      installerFor([
        '/opt/homebrew/bin/cloud',
        '/opt/homebrew/Cellar/cloud/0.8.13/libexec/lib/node_modules/@laravel/cloud-cli/bin/run.js',
      ]),
    ).toBe('homebrew')
  })

  it('reads pnpm from the shim target, since the real path is the shared store', () => {
    expect(
      installerFor([
        '/Users/me/Library/pnpm/global/v11/a4987359/node_modules/@laravel/cloud-cli/bin/run.js',
        '/Users/me/Library/pnpm/store/v11/links/@laravel/cloud-cli/0.8.14/4ad69005/node_modules/@laravel/cloud-cli/bin/run.js',
      ]),
    ).toBe('pnpm')
  })

  it('reads npm from a global lib/node_modules, on Unix and Windows', () => {
    expect(
      installerFor([
        '/usr/local/bin/cloud',
        '/usr/local/lib/node_modules/@laravel/cloud-cli/bin/run.js',
      ]),
    ).toBe('npm')
    expect(
      installerFor([
        'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@laravel\\cloud-cli\\bin\\run.js',
      ]),
    ).toBe('npm')
  })

  it('reads Bun and Yarn from their global directories', () => {
    expect(
      installerFor([
        '/Users/me/.bun/bin/cloud',
        '/Users/me/.bun/install/global/node_modules/@laravel/cloud-cli/bin/run.js',
      ]),
    ).toBe('bun')
    expect(
      installerFor([
        '/usr/local/bin/cloud',
        '/Users/me/.config/yarn/global/node_modules/@laravel/cloud-cli/bin/run.js',
      ]),
    ).toBe('yarn')
  })

  it('knows nothing of a project install, npx or Volta', () => {
    expect(installerFor(['/code/app/node_modules/@laravel/cloud-cli/bin/run.js'])).toBeNull()
    expect(
      installerFor(['/Users/me/.npm/_npx/1a2b/node_modules/@laravel/cloud-cli/bin/run.js']),
    ).toBeNull()
    expect(
      installerFor([
        '/Users/me/.volta/tools/image/packages/@laravel/cloud-cli/lib/node_modules/@laravel/cloud-cli/bin/run.js',
      ]),
    ).toBeNull()
    expect(installerFor(['/Users/me/Dev/cloud-cli-js/bin/dev.ts'])).toBeNull()
  })
})

describe('upgradeCommand', () => {
  it('pins the version everywhere but Homebrew, which follows its formula', () => {
    expect(upgradeCommand('npm', '@laravel/cloud-cli', '1.2.3')).toEqual([
      'npm',
      ['install', '--global', '@laravel/cloud-cli@1.2.3'],
    ])
    expect(upgradeCommand('pnpm', '@laravel/cloud-cli', '1.2.3')).toEqual([
      'pnpm',
      ['add', '--global', '@laravel/cloud-cli@1.2.3'],
    ])
    expect(upgradeCommand('homebrew', '@laravel/cloud-cli', '1.2.3')).toEqual([
      'brew',
      ['upgrade', 'laravel/cloud-cli/cloud'],
    ])
  })
})
