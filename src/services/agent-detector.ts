/**
 * Port of `laravel/agent-detector`.
 *
 * There is no JS release of that package, so this table has to be kept in step with
 * `vendor/laravel/agent-detector/src/AgentDetector.php`. Two details are easy to get wrong and
 * matter, because agent detection forces non-interactive mode and therefore JSON output:
 *
 *  - Detection is presence-based. The PHP tests `getenv($var) === false`, so a variable set to an
 *    empty string or `0` still identifies an agent.
 *  - Order is significant. The first matching variable in declaration order wins.
 */
import { existsSync } from 'node:fs'

export const KNOWN_AGENTS = {
  cursor: 'cursor',
  claude: 'claude',
  cowork: 'cowork',
  devin: 'devin',
  replit: 'replit',
  gemini: 'gemini',
  codex: 'codex',
  v0: 'v0',
  augmentCli: 'augment-cli',
  opencode: 'opencode',
  amp: 'amp',
  copilot: 'copilot',
  antigravity: 'antigravity',
  pi: 'pi',
  kiroCli: 'kiro-cli',
} as const

export type KnownAgent = (typeof KNOWN_AGENTS)[keyof typeof KNOWN_AGENTS]

/** Declaration order is the match order, exactly as in the PHP. */
const AGENT_ENV_VARS: ReadonlyArray<readonly [string, KnownAgent]> = [
  ['CURSOR_AGENT', KNOWN_AGENTS.cursor],
  ['GEMINI_CLI', KNOWN_AGENTS.gemini],
  ['CODEX_SANDBOX', KNOWN_AGENTS.codex],
  ['CODEX_CI', KNOWN_AGENTS.codex],
  ['CODEX_THREAD_ID', KNOWN_AGENTS.codex],
  ['AUGMENT_AGENT', KNOWN_AGENTS.augmentCli],
  ['OPENCODE_CLIENT', KNOWN_AGENTS.opencode],
  ['OPENCODE', KNOWN_AGENTS.opencode],
  ['AMP_CURRENT_THREAD_ID', KNOWN_AGENTS.amp],
  ['CLAUDECODE', KNOWN_AGENTS.claude],
  ['CLAUDE_CODE', KNOWN_AGENTS.claude],
  ['REPL_ID', KNOWN_AGENTS.replit],
  ['COPILOT_MODEL', KNOWN_AGENTS.copilot],
  ['COPILOT_ALLOW_ALL', KNOWN_AGENTS.copilot],
  ['COPILOT_GITHUB_TOKEN', KNOWN_AGENTS.copilot],
  ['COPILOT_CLI', KNOWN_AGENTS.copilot],
  ['ANTIGRAVITY_AGENT', KNOWN_AGENTS.antigravity],
  ['PI_CODING_AGENT', KNOWN_AGENTS.pi],
  ['KIRO_AGENT_PATH', KNOWN_AGENTS.kiroCli],
]

const isSet = (name: string): boolean => process.env[name] !== undefined

function fromAiAgentEnvVar(): string | null {
  const raw = process.env.AI_AGENT

  if (raw === undefined) {
    return null
  }

  const value = raw.trim()

  if (value === '') {
    return null
  }

  if (value === 'github-copilot' || value === 'github-copilot-cli') {
    return KNOWN_AGENTS.copilot
  }

  if (value.startsWith('claude-code')) {
    return KNOWN_AGENTS.claude
  }

  return value
}

function fromKnownEnvVars(): string | null {
  for (const [name, agent] of AGENT_ENV_VARS) {
    if (!isSet(name)) {
      continue
    }

    if (agent === KNOWN_AGENTS.claude && isSet('CLAUDE_CODE_IS_COWORK')) {
      return KNOWN_AGENTS.cowork
    }

    return agent
  }

  return null
}

function fromFileSystem(): string | null {
  return existsSync('/opt/.devin') ? KNOWN_AGENTS.devin : null
}

/** The detected agent's name, or null when this isn't an agent session. */
export function detectAgent(): string | null {
  return fromAiAgentEnvVar() ?? fromKnownEnvVars() ?? fromFileSystem()
}
