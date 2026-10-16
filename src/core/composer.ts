import { detectProject } from './project.js'

/**
 * Just enough of Laravel's `Composer` to answer "is this package required, and if not, add it".
 * `managed-queue:create` needs the AWS SDK to dispatch to; `resend:attach` needs Resend's.
 */

export async function hasPackage(name: string, directory = process.cwd()): Promise<boolean> {
  const project = await detectProject(directory)

  return project?.runtime === 'php' && project.packages.has(name)
}

/** Only a Composer project can be missing a package; anywhere else there is nothing to add it to. */
export async function lacksPackage(name: string, directory = process.cwd()): Promise<boolean> {
  const project = await detectProject(directory)

  return project?.runtime === 'php' && !project.packages.has(name)
}

export async function requirePackage(name: string, directory = process.cwd()): Promise<void> {
  const { execa } = await import('execa')

  await execa('composer', ['require', name], { cwd: directory })
}
