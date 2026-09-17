import { accessSync, constants, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../core/cloud-command.js'
import type { CompletionCommand, Shell } from '../core/completions.js'
import {
  completionFilename,
  completionScript,
  completionsDirectory,
  detectShell,
} from '../core/completions.js'
import type { Ui } from '../ui/headless.js'

const SHELLS: Shell[] = ['zsh', 'bash', 'fish']

export default class Completions extends CloudCommand {
  static override description = 'Generate and install shell completion scripts'

  static override args = {
    shell: Args.string({ description: 'The shell type (bash, zsh, fish)' }),
  }

  static override examples = [
    '<%= config.bin %> completions',
    '<%= config.bin %> completions zsh --print',
  ]

  static override flags = {
    print: Flags.boolean({ description: 'Print the completion script to stdout' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Completions)

    this.parsedFlags = flags

    const ui = await this.ui()
    const detected = detectShell()
    const given = asShell(args.shell)

    ui.intro('Install Shell Completions')

    // Printing is the headless path: no prompts, nothing written, straight to stdout.
    if (flags.print === true) {
      process.stdout.write(this.script(given ?? detected))

      return
    }

    const shell =
      given ??
      asShell(
        await ui.select({
          label: 'Which shell do you use?',
          options: [
            { value: 'zsh', label: 'Zsh' },
            { value: 'bash', label: 'Bash' },
            { value: 'fish', label: 'Fish' },
          ],
          defaultValue: detected,
        }),
      ) ??
      detected

    await this.install(ui, shell)
  }

  private async install(ui: Ui, shell: Shell): Promise<void> {
    if (!this.isInteractive) {
      this.failAndExit(
        'Shell completions must be installed interactively. Use --print to output the script.',
      )
    }

    const home = homedir()
    const directory = completionsDirectory(shell, home, isWritable)
    const file = join(directory, completionFilename(shell, this.config.bin))

    if (!existsSync(directory)) {
      if (!(await ui.confirm({ label: `Create completions directory at \`${directory}\`?` }))) {
        ui.error('Cancelled.')

        return
      }

      mkdirSync(directory, { recursive: true, mode: 0o755 })
    }

    const label = existsSync(file)
      ? `Overwrite existing completion script at ${file}?`
      : `Write completion script to ${file}?`

    if (!(await ui.confirm({ label }))) {
      ui.error('Cancelled.')

      return
    }

    writeFileSync(file, this.script(shell))

    ui.success(`Completion script written to \`${file}\`.`)

    await this.explain(ui, shell, directory)
  }

  /** What still has to be done by hand once the file is in place. */
  private async explain(ui: Ui, shell: Shell, directory: string): Promise<void> {
    if (shell === 'fish') {
      ui.info('Completions will be available in new Fish sessions.')
      ui.info('Reload your shell to enable completions: `source ~/.config/fish/config.fish`')

      return
    }

    if (shell === 'bash') {
      if (directory.startsWith(homedir()) && directory.includes('.bash_completion.d')) {
        ui.info('Add the following to `~/.bashrc`:')
        ui.codeBlock(`for f in ${directory}/*; do source "$f"; done`, 'shell')
      }

      ui.info('Reload your shell to enable completions: `exec bash`')

      return
    }

    // zsh only finds the file once its directory is on `fpath`.
    if ((process.env.FPATH ?? '').includes(directory)) {
      ui.info('Reload your shell to enable completions: `exec zsh`')

      return
    }

    const lines = [`fpath=(${directory} $fpath)`, 'autoload -Uz compinit && compinit']
    const zshrc = join(homedir(), '.zshrc')

    ui.codeBlock(lines.join('\n'), 'shell')

    if (existsSync(zshrc) && (await ui.confirm({ label: 'Add the above to your ~/.zshrc?' }))) {
      appendMissing(zshrc, lines)
    } else {
      ui.info('Add the following to `~/.zshrc`:')
      ui.codeBlock(lines.join('\n'), 'shell')
    }

    ui.info('Reload your shell to enable completions: `exec zsh`')
  }

  private script(shell: Shell): string {
    return completionScript(shell, this.config.bin, this.completionCommands())
  }

  /**
   * Every command and alias, with the flags a person can pass to it. Keyed by id on the way in:
   * oclif lists an alias as a command of its own *and* on the command it points at, so an alias
   * turns up several times over.
   */
  private completionCommands(): CompletionCommand[] {
    const commands = new Map<string, CompletionCommand>()

    for (const loadable of this.config.commands) {
      if (loadable.hidden) {
        continue
      }

      const summary = loadable.summary ?? loadable.description ?? ''

      const flags = Object.entries(loadable.flags)
        .filter(([, flag]) => flag.hidden !== true)
        .map(([name, flag]) => ({
          name,
          summary: flag.summary ?? flag.description ?? '',
          takesValue: flag.type === 'option',
        }))

      for (const id of [loadable.id, ...loadable.aliases]) {
        commands.set(id, { id, summary, flags })
      }
    }

    return [...commands.values()].sort((a, b) => a.id.localeCompare(b.id))
  }
}

const asShell = (value: string | undefined): Shell | undefined =>
  SHELLS.find((shell) => shell === value)

function isWritable(path: string): boolean {
  try {
    accessSync(path, constants.W_OK)

    return true
  } catch {
    return false
  }
}

/** Appends only the lines that are not already there, so running this twice changes nothing. */
function appendMissing(path: string, lines: readonly string[]): void {
  const contents = readFileSync(path, 'utf8')
  const missing = lines.filter((line) => !contents.includes(line))

  if (missing.length > 0) {
    writeFileSync(path, `${contents}${missing.join('\n')}\n`)
  }
}
