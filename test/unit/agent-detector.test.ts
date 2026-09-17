import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { detectAgent } from '../../src/core/agent-detector.js'
import parityCases from './agent-parity.json' with { type: 'json' }

type ParityCase = { name: string; env: Record<string, string>; agent: string | null }

/** Every variable the detector consults, cleared between cases so they can't leak. */
const MANAGED_VARS = [
  'AI_AGENT',
  'CLAUDECODE',
  'CLAUDE_CODE',
  'CLAUDE_CODE_IS_COWORK',
  'CURSOR_AGENT',
  'GEMINI_CLI',
  'CODEX_SANDBOX',
  'CODEX_CI',
  'CODEX_THREAD_ID',
  'AUGMENT_AGENT',
  'OPENCODE_CLIENT',
  'OPENCODE',
  'AMP_CURRENT_THREAD_ID',
  'REPL_ID',
  'COPILOT_MODEL',
  'COPILOT_ALLOW_ALL',
  'COPILOT_GITHUB_TOKEN',
  'COPILOT_CLI',
  'ANTIGRAVITY_AGENT',
  'PI_CODING_AGENT',
  'KIRO_AGENT_PATH',
]

let saved: Record<string, string | undefined> = {}

beforeEach(() => {
  saved = Object.fromEntries(MANAGED_VARS.map((name) => [name, process.env[name]]))

  for (const name of MANAGED_VARS) {
    delete process.env[name]
  }
})

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[name]
    } else {
      process.env[name] = value
    }
  }
})

/**
 * `agent-parity.json` records what `laravel/agent-detector` — the package that defines which env
 * var means which agent — answers for each of these combinations. Detecting an agent forces
 * non-interactive mode, which forces JSON output, so a divergence here silently changes what every
 * command prints.
 */
describe('agent detection parity with laravel/agent-detector', () => {
  it.each(parityCases as ParityCase[])('$name', ({ env, agent }) => {
    for (const [name, value] of Object.entries(env)) {
      process.env[name] = value
    }

    expect(detectAgent()).toBe(agent)
  })
})

describe('presence-based detection', () => {
  it('treats an empty string as present, because presence is the whole test', () => {
    process.env.CLAUDECODE = ''
    expect(detectAgent()).toBe('claude')
  })

  it('treats "0" as present for the same reason', () => {
    process.env.CURSOR_AGENT = '0'
    expect(detectAgent()).toBe('cursor')
  })

  it('honors declaration order when several agents are signaled', () => {
    process.env.CLAUDECODE = '1'
    process.env.CURSOR_AGENT = '1'
    expect(detectAgent()).toBe('cursor')
  })
})
