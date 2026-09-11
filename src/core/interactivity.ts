import { detectAgent } from '../services/agent-detector.js'

const CI_ENV_VARS = ['CI', 'GITHUB_ACTIONS', 'GITLAB_CI', 'JENKINS_URL', 'CIRCLECI', 'TRAVIS']

export function isNonInteractiveEnvironment(): boolean {
  if (detectAgent() !== null) {
    return true
  }

  return CI_ENV_VARS.some((name) => {
    const value = process.env[name]

    return typeof value === 'string' && value !== '' && value !== '0' && value !== 'false'
  })
}

/**
 * Port of `BaseCommand::isInteractive()`.
 *
 * Deliberately reads raw argv rather than parsed flags: oclif calls `jsonEnabled()` before
 * `parse()` on the error path, and the PHP does the same thing for the same reason
 * (`DetectsNonInteractiveEnvironments::isInteractiveSession()` scans `$_SERVER['argv']`).
 */
export function isInteractive(argv: readonly string[]): boolean {
  if (argv.includes('--no-interaction') || argv.includes('-n')) {
    return false
  }

  if (isNonInteractiveEnvironment()) {
    return false
  }

  if (!process.stdin.isTTY) {
    return false
  }

  if (argv.includes('--json')) {
    return false
  }

  return true
}

/**
 * The core contract: JSON is emitted whenever `--json` is passed *or* the run is not interactive,
 * so every command has to work headlessly.
 */
export function wantsJson(argv: readonly string[]): boolean {
  return argv.includes('--json') || !isInteractive(argv)
}
