# Laravel Cloud CLI

<p>
<a href="https://github.com/laravel/cloud-cli/actions"><img src="https://github.com/laravel/cloud-cli/actions/workflows/ci.yml/badge.svg" alt="Build Status"></a>
<a href="https://www.npmjs.com/package/@laravel/cloud-cli"><img src="https://img.shields.io/npm/dt/@laravel/cloud-cli" alt="Total Downloads"></a>
<a href="https://www.npmjs.com/package/@laravel/cloud-cli"><img src="https://img.shields.io/npm/v/@laravel/cloud-cli" alt="Latest Stable Version"></a>
<a href="https://www.npmjs.com/package/@laravel/cloud-cli"><img src="https://img.shields.io/npm/l/@laravel/cloud-cli" alt="License"></a>
</p>

## Introduction

The Laravel Cloud CLI lets you deploy and manage your [Laravel Cloud](https://cloud.laravel.com) applications from the terminal. Applications, environments, databases, caches, object storage, domains, WebSockets, queues and more are all a command away.

The CLI works with every stack Laravel Cloud runs, including Laravel, Symfony, Node.js, Bun, Deno, Python, Go, Ruby and Rust.

## Installation

The Laravel Cloud CLI requires Node.js 22 or greater and Git. You may install it using Homebrew:

```sh
brew tap laravel/cloud-cli https://github.com/laravel/cloud-cli
brew install laravel/cloud-cli/cloud
```

Or, using npm:

```sh
npm install -g @laravel/cloud-cli
```

To update the CLI later, run the `self-update` command. It finds how the CLI was installed and upgrades it the same way:

```sh
cloud self-update
```

If you would like to create a GitHub or GitLab repository for a project that does not have a Git remote yet, you should also install the [GitHub CLI](https://cli.github.com) or [GitLab CLI](https://gitlab.com/gitlab-org/cli).

### With the Laravel CLI

The [Laravel CLI](https://github.com/laravel/cli) can install Cloud for you and run it as `laravel cloud`:

```sh
laravel extension install cloud
laravel cloud deploy
```

Run that way, Cloud's help and hints say `laravel cloud`, and the Laravel CLI keeps it up to date with `laravel extension upgrade cloud` instead of `self-update`. If the Laravel CLI runs a copy you installed yourself, such as one from Homebrew or your application's `node_modules`, update it the way you installed it. Shell completions are only available for the standalone `cloud` command.

## Getting Started

To get started, authenticate with Laravel Cloud using the `auth` command. This opens your browser and stores an API token for each of your organizations in `~/.config/cloud/config.json`:

```sh
cloud auth
```

Next, from the root of your project, run the `ship` command to create a new application and deploy it:

```sh
cloud ship
```

Once your application exists, the `deploy` command will deploy your latest changes:

```sh
cloud deploy
```

Every command will ask for anything you don't pass it. To see every available command, run `cloud --help`. You may view the options for a specific command using `cloud <command> --help`.

### Repository Defaults

If you would like to link your repository to an application so that future commands stop asking which one you mean, you may use the `repo:config` command:

```sh
cloud repo:config
```

### Shell Completions

The `completions` command installs completions for zsh, bash and fish, writing the script wherever your shell already looks for it:

```sh
cloud completions
```

## CI and Coding Agents

In CI, under a coding agent, when stdin isn't a terminal, or when the `-n` / `--no-interaction` flag is given, every command prints JSON and never prompts. The `--json` flag does the same anywhere.

When running in CI, you should provide an [API token](https://laravel.com/cloud/docs/api/authentication#create-an-api-token) using the `LARAVEL_CLOUD_TOKEN` environment variable. This token takes precedence over any stored tokens and is never written to disk:

```sh
export LARAVEL_CLOUD_TOKEN=your-api-token

cloud deploy my-app production -n
```

Of course, you may also store a token for later use. Pipe the token to the command so it stays out of your process list:

```sh
echo "$LARAVEL_CLOUD_TOKEN" | cloud auth:token --add -n
```

### Reading Output

The `--fields` option filters the output using dot-separated paths. Unknown fields are ignored:

```sh
cloud application:get my-app --json --fields=id,name,environments.name
```

Sensitive values such as tokens, credentials and environment variables are masked unless you pass `--show-sensitive`. Errors and warnings are written to stderr as a single line of JSON, so stdout always parses.

A few more things are worth knowing when scripting the CLI:

- Destructive commands require the `--force` flag when nothing can ask for confirmation.
- Lists stop at `--limit` (1000 by default, `0` for all) and warn on stderr when they stop short.
- The `deploy` and `command:run` commands print a line of JSON each time the status changes, then a final line describing the result. Both exit with a non-zero code when what they ran fails.

### Exit Codes

| Code  | Meaning                                             |
| ----- | --------------------------------------------------- |
| `0`   | Success                                             |
| `1`   | Failure                                             |
| `2`   | Invalid usage                                       |
| `4`   | Authentication required                             |
| `5`   | The API rejected the input; stderr names the fields |
| `127` | Unknown command                                     |
| `130` | Interrupted                                         |

### Agent Skills

The `skills:install` command installs the CLI's skills for Claude Code, Cursor, Junie, GitHub Copilot and other coding agents:

```sh
cloud skills:install
```

## Feedback

If something got in your way, such as a wrong result, a confusing error or a missing feature, you may let the Laravel Cloud team know using the `feedback` command:

```sh
cloud feedback "The deploy output should include the commit message"
```

## Contributing

Thank you for considering contributing to the Laravel Cloud CLI! The contribution guide can be found in the [Laravel documentation](https://laravel.com/docs/contributions).

## Code of Conduct

In order to ensure that the Laravel community is welcoming to all, please review and abide by the [Code of Conduct](https://laravel.com/docs/contributions#code-of-conduct).

## Security Vulnerabilities

Please review [our security policy](https://github.com/laravel/cloud-cli/security/policy) on how to report security vulnerabilities.

## License

The Laravel Cloud CLI is open-sourced software licensed under the [MIT license](LICENSE.md).
