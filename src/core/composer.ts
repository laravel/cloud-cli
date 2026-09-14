import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Just enough of Laravel's `Composer` to answer "is this package required, and if not, add it".
 * `managed-queue:create` is the only caller — a managed queue needs the AWS SDK to dispatch to.
 */

type ComposerJson = { require?: Record<string, string>; 'require-dev'?: Record<string, string> }

export async function hasPackage(name: string, directory = process.cwd()): Promise<boolean> {
  const manifest = await readManifest(directory)

  if (manifest === null) {
    return false
  }

  return name in { ...manifest.require, ...manifest['require-dev'] }
}

export async function requirePackage(name: string, directory = process.cwd()): Promise<void> {
  const { execa } = await import('execa')

  await execa('composer', ['require', name], { cwd: directory })
}

async function readManifest(directory: string): Promise<ComposerJson | null> {
  try {
    return JSON.parse(await readFile(join(directory, 'composer.json'), 'utf8')) as ComposerJson
  } catch {
    // No manifest, or one nobody can parse. Either way there is nothing here to go on.
    return null
  }
}
