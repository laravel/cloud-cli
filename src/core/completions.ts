/**
 * The completion scripts, generated from the command list rather than from a callback into the
 * binary. Symfony's `DumpCompletionCommand`, which the PHP uses, writes a script that shells out
 * to `cloud _complete` on every keystroke; these are self-contained.
 */

export type CompletionFlag = { name: string; summary: string; takesValue: boolean }

export type CompletionCommand = { id: string; summary: string; flags: CompletionFlag[] }

export type Shell = 'zsh' | 'bash' | 'fish'

/** `$SHELL`'s basename, falling back to zsh — which is what the PHP assumes too. */
export function detectShell(): Shell {
  const shell = (process.env.SHELL ?? '/bin/zsh').split('/').pop() ?? 'zsh'

  return shell === 'bash' || shell === 'fish' ? shell : 'zsh'
}

export function completionScript(shell: Shell, bin: string, commands: CompletionCommand[]): string {
  if (shell === 'bash') {
    return bashScript(bin, commands)
  }

  return shell === 'fish' ? fishScript(bin, commands) : zshScript(bin, commands)
}

/** Quoting rules differ per shell, but every one of them wants the first line only. */
const summarise = (summary: string): string => summary.split('\n')[0] ?? ''

const escapeZsh = (value: string): string =>
  summarise(value)
    .replaceAll("'", "'\\''")
    .replaceAll(':', '\\:')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')

function zshScript(bin: string, commands: CompletionCommand[]): string {
  const listed = commands
    .map((command) => `    '${command.id.replaceAll(':', '\\:')}:${escapeZsh(command.summary)}'`)
    .join('\n')

  const perCommand = commands
    .map((command) => {
      if (command.flags.length === 0) {
        return `    ${command.id})\n      ;;`
      }

      // Every line but the last needs a continuation, or zsh stops reading at the first newline.
      const flags = command.flags
        .map(
          (flag) =>
            `        '--${flag.name}${flag.takesValue ? '=' : ''}[${escapeZsh(flag.summary)}]'`,
        )
        .join(' \\\n')

      return `    ${command.id})\n      _arguments -S \\\n${flags}\n      ;;`
    })
    .join('\n')

  return `#compdef ${bin}

_${bin}() {
  local -a _commands
  _commands=(
${listed}
  )

  _arguments -C '1: :->command' '*::arg:->args'

  case $state in
  command)
    _describe -t commands '${bin} command' _commands
    ;;
  args)
    case $words[1] in
${perCommand}
    esac
    ;;
  esac
}

_${bin}
`
}

/** One line per command — the id, then its flags — and `compgen` filtering it. */
function bashScript(bin: string, commands: CompletionCommand[]): string {
  const listed = commands
    .map((command) => `${command.id} ${command.flags.map((flag) => `--${flag.name}`).join(' ')}`)
    .join('\n')

  return `#!/usr/bin/env bash

_${bin}_autocomplete()
{
  local cur="\${COMP_WORDS[COMP_CWORD]}" opts IFS=$' \\t\\n'
  COMPREPLY=()

  local commands="
${listed}
"

  if [[ "$cur" != "-"* ]]; then
    opts=$(printf "%s" "$commands" | grep -Eo '^[a-zA-Z0-9:_-]+')
  else
    opts=$(printf "%s" "$commands" | grep "^\${COMP_WORDS[1]} " | sed -n "s/^\${COMP_WORDS[1]} //p")
  fi

  _get_comp_words_by_ref -n : cur
  COMPREPLY=( $(compgen -W "\${opts}" -- \${cur}) )
  __ltrim_colon_completions "$cur"

  return 0
}

complete -o default -F _${bin}_autocomplete ${bin}
`
}

const escapeFish = (value: string): string => summarise(value).replaceAll("'", "\\'")

function fishScript(bin: string, commands: CompletionCommand[]): string {
  const lines = [`complete -c ${bin} -f`]

  for (const command of commands) {
    lines.push(
      `complete -c ${bin} -n '__fish_use_subcommand' -a '${command.id}' -d '${escapeFish(command.summary)}'`,
    )

    for (const flag of command.flags) {
      lines.push(
        `complete -c ${bin} -n '__fish_seen_subcommand_from ${command.id}' -l ${flag.name}${flag.takesValue ? ' -r' : ''} -d '${escapeFish(flag.summary)}'`,
      )
    }
  }

  return `${lines.join('\n')}\n`
}

/** Where a shell looks for a completion file, preferring a directory it can already write to. */
export function completionsDirectory(
  shell: Shell,
  home: string,
  writable: (path: string) => boolean,
): string {
  if (shell === 'fish') {
    return `${home}/.config/fish/completions`
  }

  const candidates =
    shell === 'zsh'
      ? ['/opt/homebrew/share/zsh/site-functions', '/usr/local/share/zsh/site-functions']
      : [
          '/opt/homebrew/etc/bash_completion.d',
          '/usr/local/etc/bash_completion.d',
          `${home}/.local/share/bash-completion/completions`,
        ]

  return (
    candidates.find((path) => writable(path)) ??
    (shell === 'zsh' ? `${home}/.zsh/completions` : `${home}/.bash_completion.d`)
  )
}

export const completionFilename = (shell: Shell, bin: string): string =>
  shell === 'zsh' ? `_${bin}` : shell === 'fish' ? `${bin}.fish` : bin
