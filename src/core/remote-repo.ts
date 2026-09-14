import { CloudError, CommandExit } from './errors.js'
import { EXIT_CODES } from './exit-codes.js'
import { addAll, commit, currentDirectoryName, hasRemote, initRepo, isRepo, push } from './git.js'
import type { RepositoryCreator } from './repository-creators.js'
import { repositoryCreators } from './repository-creators.js'
import { repositoryUrl } from './source-providers.js'
import type { Ui } from '../ui/headless.js'

/**
 * Cloud deploys from a repository, so a command that needs one offers to create it. Port of
 * `Concerns\RequiresRemoteGitRepo`.
 *
 * Returns quietly when a remote already exists, which is almost always. Everything below that is
 * the first-run path: init the repository, create it on GitHub or GitLab through their CLI, and
 * push.
 */

export async function ensureRemoteGitRepo(ui: Ui, interactive: boolean): Promise<void> {
  if (await hasRemote()) {
    return
  }

  if (!interactive) {
    throw new CloudError(
      'This directory has no Git remote. A Git repository is required to deploy to Laravel Cloud.',
    )
  }

  const creators = await repositoryCreators()

  if (creators.length === 0) {
    ui.warning(
      'This directory has no Git remote. A Git repository is required to deploy to Laravel Cloud.',
    )

    ui.warning(
      'Create one and add it as a remote, or sign in to the GitHub CLI (gh) or GitLab CLI (glab) to create it from here.',
    )

    throw new CommandExit(EXIT_CODES.failure)
  }

  await ensureRepository(ui)

  const creator = await selectCreator(ui, creators)
  const owner = await selectOwner(ui, creator)

  const name = await ui.text({
    label: 'Repository name',
    defaultValue: currentDirectoryName(),
    required: true,
  })

  const visibility = await ui.select({
    label: 'Repository visibility',
    options: [
      { value: 'private', label: 'Private' },
      { value: 'public', label: 'Public' },
    ],
    defaultValue: 'private',
  })

  const created = await creator.createRepository(name, owner, visibility === 'private')

  if (!created.ok) {
    ui.error(`Failed to create repository: ${created.stderr}`)

    throw new CommandExit(EXIT_CODES.failure)
  }

  ui.info(`Repository created: ${await repositoryUrl(`${owner}/${name}`)}`)

  if (!(await ui.confirm({ label: 'Would you like to add, commit, and push your files?' }))) {
    return
  }

  await commitAndPush(ui, creator)
}

/** An existing repository just needs a remote; a bare directory needs `git init` first. */
async function ensureRepository(ui: Ui): Promise<void> {
  if (await isRepo()) {
    if (
      await ui.confirm({ label: 'No Git remote found. Would you like to create a repository?' })
    ) {
      return
    }

    throw new CommandExit(EXIT_CODES.success)
  }

  const wanted = await ui.confirm({
    label: 'This directory is not a Git repository. Would you like to create one?',
  })

  if (!wanted) {
    ui.warning('Your codebase must be in a Git repository in order to deploy to Laravel Cloud.')

    throw new CommandExit(EXIT_CODES.success)
  }

  await initRepo()

  ui.info('Git repository initialized.')
}

async function selectCreator(ui: Ui, creators: RepositoryCreator[]): Promise<RepositoryCreator> {
  const [sole] = creators

  if (creators.length === 1 && sole !== undefined) {
    ui.info(`Using ${sole.label}.`)

    return sole
  }

  const chosen = await ui.select({
    label: 'Where should the repository be created?',
    options: creators.map((creator) => ({ value: creator.provider, label: creator.label })),
  })

  return creators.find((creator) => creator.provider === chosen) ?? (sole as RepositoryCreator)
}

async function selectOwner(ui: Ui, creator: RepositoryCreator): Promise<string> {
  const owners = await creator.owners()
  const [sole] = owners

  if (owners.length === 0) {
    ui.error(`Could not read any accounts from ${creator.cli}.`)

    throw new CommandExit(EXIT_CODES.failure)
  }

  if (owners.length === 1 && sole !== undefined) {
    ui.info(`Using account: ${sole}`)

    return sole
  }

  return ui.select({
    label: 'Which account should own this repository?',
    options: owners.map((owner) => ({ value: owner, label: owner })),
    defaultValue: sole ?? '',
  })
}

async function commitAndPush(ui: Ui, creator: RepositoryCreator): Promise<void> {
  const message = await ui.text({
    label: 'Commit message',
    defaultValue: 'first commit',
    required: true,
  })

  await addAll()

  const committed = await commit(message)

  if (!committed.ok) {
    ui.error(`Failed to commit: ${committed.stderr}`)

    throw new CommandExit(EXIT_CODES.failure)
  }

  ui.info('Files committed successfully.')

  const pushed = await push()

  if (!pushed.ok) {
    ui.error(`Failed to push: ${pushed.stderr}`)

    throw new CommandExit(EXIT_CODES.failure)
  }

  ui.info(`Pushed to ${creator.label} successfully.`)
}
