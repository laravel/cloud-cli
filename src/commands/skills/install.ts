import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Flags } from '@oclif/core'
import type { Scope, Skill } from '../../core/agent-skills.js'
import {
  AGENTS,
  agentSkillPath,
  detectAgents,
  fetchSkills,
  isGloballyInstalled,
} from '../../core/agent-skills.js'
import { CloudCommand, hidingOrganization } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import type { Ui } from '../../ui/headless.js'
import { CloudError } from '../../core/errors.js'

export default class SkillsInstall extends CloudCommand {
  static override baseFlags = hidingOrganization(CloudCommand.baseFlags)

  static override description =
    'Install Laravel Cloud CLI agent skills for all supported coding agents'

  static override examples = cli('skills:install', 'skills:install --global --agent=claude --force')

  static override flags = {
    global: Flags.boolean({ description: 'Install skills globally' }),
    project: Flags.boolean({ description: 'Install skills to the current project' }),
    agent: Flags.string({
      description: 'Agents to install for (claude, cursor, junie, github, agents)',
      multiple: true,
    }),
    force: Flags.boolean({ description: 'Overwrite existing skills' }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(SkillsInstall)
    const ui = this.open('Install Agent Skills', flags)

    const skills = await ui.spin('Fetching skills from GitHub...', () => fetchSkills())

    if (skills.length === 0) {
      throw new CloudError('No skills found in the repository.')
    }

    const paths = await this.skillPaths(ui, flags)
    const installed: string[] = []
    const skipped: string[] = []

    for (const skill of skills) {
      const written = this.write(skill, paths, flags.force === true)

      if (written.length === 0) {
        ui.warning(
          `Skill '${skill.name}' already exists in all target locations. Use --force to overwrite.`,
        )
        skipped.push(skill.name)

        continue
      }

      ui.success(`Skill \`${skill.name}\` installed to:\n\n${written.join('\n')}`)
      installed.push(skill.name)
    }

    // Exits 0 on a JSON run even when nothing was installed: the payload says which skills were
    // skipped, and the exit code is part of the contract.
    this.respond({ installed, skipped })

    if (installed.length === 0 && skipped.length > 0) {
      ui.warning('All skills already installed. Use --force to overwrite.')

      this.exit(1)
    }
  }

  /** Every file written, which is also how the caller tells an install from a skip. */
  private write(skill: Skill, paths: readonly string[], force: boolean): string[] {
    const written: string[] = []

    for (const base of paths) {
      const target = join(base, skill.name)

      if (existsSync(target)) {
        if (!force) {
          continue
        }

        rmSync(target, { recursive: true, force: true })
      }

      for (const [relative, contents] of skill.files) {
        const file = join(target, relative)

        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, contents)
        written.push(file)
      }
    }

    return written
  }

  private async skillPaths(
    ui: Ui,
    flags: { global?: boolean; project?: boolean; agent?: string[] | undefined },
  ): Promise<string[]> {
    // A CLI that is a dependency of this project is installing for this project.
    const scope: Scope =
      flags.global === true
        ? 'global'
        : flags.project === true || !isGloballyInstalled()
          ? 'project'
          : 'global'

    const agents = await this.agents(ui, scope, flags.agent ?? [])

    return agents.map((agent) => agentSkillPath(agent, scope))
  }

  private async agents(ui: Ui, scope: Scope, requested: readonly string[]): Promise<string[]> {
    const known = Object.keys(AGENTS)
    const explicit = requested.filter((agent) => agent !== '' && known.includes(agent))

    if (explicit.length > 0) {
      return explicit
    }

    const detected = detectAgents(scope)
    const fallback = detected.length > 0 ? detected : known

    if (!this.isInteractive) {
      return fallback
    }

    return [
      ...(await ui.multiselect({
        label: 'Which agents do you want to install skills for?',
        options: known.map((agent) => ({ value: agent, label: agentLabel(agent) })),
        defaultValues: fallback,
      })),
    ]
  }
}

const agentLabel = (agent: string): string =>
  agent === 'agents'
    ? 'Generic agent skills (for any agent)'
    : agent.charAt(0).toUpperCase() + agent.slice(1)
