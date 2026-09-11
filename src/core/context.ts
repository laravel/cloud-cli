/** Port of `App\Support\ContextDetector` — attribution headers, resolved once per process. */

const TERMINALS: Record<string, string> = {
  ghostty: 'Ghostty',
  'iTerm.app': 'iTerm',
  Apple_Terminal: 'Terminal',
  vscode: 'VS Code',
  WezTerm: 'WezTerm',
  Alacritty: 'Alacritty',
  tmux: 'tmux',
}

/**
 * Port of `laravel/agent-detector`. There is no JS equivalent, so the lookup table lives here and
 * has to be kept in step with the PHP package.
 */
const AGENT_ENV_VARS: Record<string, string> = {
  CLAUDECODE: 'claude-code',
  CURSOR_AGENT: 'cursor',
  GEMINI_CLI: 'gemini',
  CODEX_SANDBOX: 'codex',
  CODEX_SANDBOX_NETWORK_DISABLED: 'codex',
  OPENCODE: 'opencode',
  AMP_CURRENT_THREAD_ID: 'amp',
  COPILOT_AGENT_ID: 'copilot',
  AUGMENT_AGENT: 'augment',
  ANTIGRAVITY_AGENT: 'antigravity',
  KIRO_AGENT_PATH: 'kiro',
  REPL_ID: 'replit',
  PI_CODING_AGENT: 'pi',
}

let terminalResolved = false
let resolvedTerminal: string | null = null
let agentResolved = false
let resolvedAgent: string | null = null

export function terminal(): string | null {
  if (!terminalResolved) {
    const termProgram = process.env.TERM_PROGRAM

    resolvedTerminal =
      termProgram === undefined || termProgram === ''
        ? null
        : (TERMINALS[termProgram] ?? termProgram)
    terminalResolved = true
  }

  return resolvedTerminal
}

export function agent(): string | null {
  if (!agentResolved) {
    const override = process.env.AI_AGENT?.trim()

    if (override) {
      resolvedAgent = override
    } else {
      const hit = Object.entries(AGENT_ENV_VARS).find(([key]) => {
        const value = process.env[key]

        return typeof value === 'string' && value !== '' && value !== '0' && value !== 'false'
      })

      resolvedAgent = hit?.[1] ?? null
    }

    agentResolved = true
  }

  return resolvedAgent
}

export function isAgent(): boolean {
  return agent() !== null
}

/** Test seam — the PHP has `ContextDetector::flush()` for the same reason. */
export function flushContext(): void {
  terminalResolved = false
  resolvedTerminal = null
  agentResolved = false
  resolvedAgent = null
}
