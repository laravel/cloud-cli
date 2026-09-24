import { Help, type Command, type Config, type Interfaces } from '@oclif/core'
import ansis from 'ansis'

/**
 * The root help lists every command under its topic, the way `artisan list` does.
 *
 * oclif's own root lists only topics, labeled — before `oclif.topics` existed — with their first
 * command's description, so finding `cache:types` meant knowing to ask `cloud cache`. Its `all`
 * option would list everything but also reveals hidden commands, `playground` among them.
 *
 * Every id pads to one width so the summaries form a single column down the whole page, and the
 * topic prefix is dim under its own heading so the verb is what the eye lands on.
 */
export default class CloudHelp extends Help {
  // ansis turns color on for `COLORTERM=truecolor` whether or not stdout is a terminal, which
  // leaves escape codes in `cloud --help | grep`.
  constructor(config: Config, options: Partial<Interfaces.HelpOptions> = {}) {
    super(config, { ...options, stripAnsi: options.stripAnsi ?? process.stdout.isTTY !== true })
  }

  protected override async showRootHelp(): Promise<void> {
    // oclif lists an alias as a command of its own, with its own id among its aliases.
    const commands = this.sortedCommands.filter((command) => !command.aliases.includes(command.id))
    const topics = this.sortedTopics.filter((topic) => !topic.name.includes(':'))
    const width = Math.max(...commands.map((command) => command.id.length))

    const rows = (list: Command.Loadable[], prefix: string): string =>
      this.renderList(
        list.map((command) => [
          ansis.dim(prefix) +
            ansis.cyan(command.id.slice(prefix.length)) +
            ' '.repeat(width - command.id.length),
          this.summary(command) ?? '',
        ]),
        { indentation: 2, spacer: '\n', stripAnsi: this.opts.stripAnsi },
      )

    const block = (heading: string, body: string): string => `${heading}\n${this.indent(body)}`

    const sections = [
      `${ansis.bold('Laravel Cloud CLI')} ${ansis.dim(this.config.version)}`,
      block(
        ansis.bold('USAGE'),
        `${ansis.dim('$')} ${this.config.bin} ${ansis.cyan('<command>')} ${ansis.dim('[flags]')}`,
      ),
      block(
        ansis.bold('COMMANDS'),
        rows(
          commands.filter((command) => !command.id.includes(':')),
          '',
        ),
      ),
      ...topics.map((topic) =>
        block(
          `${ansis.bold(topic.name)}  ${ansis.dim(topic.description ?? '')}`,
          rows(
            commands.filter((command) => command.id.startsWith(`${topic.name}:`)),
            `${topic.name}:`,
          ),
        ),
      ),
      ansis.dim(`Run \`${this.config.bin} <command> --help\` for a command's flags.`),
    ]

    const output = sections.join('\n\n')

    this.log(this.opts.stripAnsi ? ansis.strip(output) : output)
  }
}
