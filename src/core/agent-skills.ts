import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { CloudError } from './errors.js'

/**
 * The skills live in `laravel/agent-skills` on GitHub rather than in this repo, so they can be
 * updated without shipping a new CLI. Port of `SkillsInstall` plus its two concerns.
 */

const REPO = 'laravel/agent-skills'
const REPO_PATH = 'laravel-cloud/skills'
const TIMEOUT_MS = 30_000

/** Every agent that reads a skills directory, and where it reads it from. */
export const AGENTS: Record<string, { global: string; project: string }> = {
  claude: { global: '.claude/skills', project: '.claude/skills' },
  cursor: { global: '.cursor/skills', project: '.cursor/skills' },
  junie: { global: '.junie/skills', project: '.junie/skills' },
  github: { global: '.github/skills', project: '.github/skills' },
  agents: { global: '.agents/skills', project: '.agents/skills' },
}

export type Scope = 'global' | 'project'

export const agentSkillPath = (agent: string, scope: Scope): string => {
  const relative = AGENTS[agent]?.[scope] ?? ''

  return join(scope === 'project' ? process.cwd() : homedir(), relative)
}

/** An agent counts as present when its own directory exists, skills installed or not. */
export const detectAgents = (scope: Scope): string[] =>
  Object.keys(AGENTS).filter((agent) => existsSync(join(agentSkillPath(agent, scope), '..')))

/**
 * Whether the CLI is a global install rather than a dependency of the project in front of us,
 * which is what decides where skills go when nobody says.
 */
export const isGloballyInstalled = (): boolean =>
  !existsSync(join(process.cwd(), 'node_modules', '@laravel', 'cloud-cli'))

/** A skill is a directory of files, keyed by its path inside that directory. */
export type Skill = { name: string; files: Map<string, string> }

type TreeEntry = { path: string; type: string }

export async function fetchSkills(): Promise<Skill[]> {
  const tree = await fetchTree()
  const prefix = `${REPO_PATH}/`

  const markers = tree.filter(
    (entry) =>
      entry.type === 'blob' && entry.path.startsWith(prefix) && basename(entry.path) === 'SKILL.md',
  )

  const skills = await Promise.all(
    markers.map(async (marker) => {
      const directory = marker.path.slice(0, marker.path.lastIndexOf('/'))

      const files = tree.filter(
        (entry) => entry.type === 'blob' && entry.path.startsWith(`${directory}/`),
      )

      const downloaded = await Promise.all(
        files.map(
          async (file) => [file.path.slice(directory.length + 1), await raw(file.path)] as const,
        ),
      )

      return {
        name: basename(directory),
        // A file that would not download is left out rather than written empty.
        files: new Map(downloaded.filter((entry): entry is [string, string] => entry[1] !== null)),
      }
    }),
  )

  return skills.filter((skill) => skill.files.size > 0)
}

async function fetchTree(): Promise<TreeEntry[]> {
  const response = await get(
    `https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`,
    'application/vnd.github.v3+json',
  )

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const message =
      typeof body === 'object' && body !== null && 'message' in body
        ? String((body as { message: unknown }).message)
        : 'Unknown error'

    throw new CloudError(
      `Failed to fetch repository tree from GitHub: ${message} (HTTP ${response.status})`,
    )
  }

  const body: unknown = await response.json()
  const tree = typeof body === 'object' && body !== null ? (body as { tree?: unknown }).tree : []

  return Array.isArray(tree) ? (tree as TreeEntry[]) : []
}

async function raw(path: string): Promise<string | null> {
  const response = await get(`https://raw.githubusercontent.com/${REPO}/main/${path}`)

  return response.ok ? response.text() : null
}

const get = (url: string, accept?: string): Promise<Response> =>
  fetch(url, {
    headers: {
      'User-Agent': 'Laravel-Cloud-CLI',
      ...(accept === undefined ? {} : { Accept: accept }),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
