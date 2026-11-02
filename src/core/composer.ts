import { detectProject, type Framework } from './project.js'

/**
 * Just enough of Laravel's `Composer` to answer "is this package required, and if not, add it".
 * `managed-queue:create` needs a queue driver; `resend:attach` needs a Resend mail transport.
 */

/**
 * The package a feature needs on this framework, or null when it already has one or needs none.
 * Any package in a framework's list will do; the first is the one to install.
 */
export async function neededPackage(
  needs: Partial<Record<Framework, readonly string[]>>,
  directory = process.cwd(),
): Promise<string | null> {
  const project = await detectProject(directory)

  if (project === null || project.framework === null) {
    return null
  }

  const accepted = needs[project.framework]

  if (accepted === undefined) {
    return null
  }

  return accepted.some((name) => project.packages.has(name)) ? null : (accepted[0] ?? null)
}

export async function requirePackage(name: string, directory = process.cwd()): Promise<void> {
  const { execa } = await import('execa')

  await execa('composer', ['require', name], { cwd: directory })
}
