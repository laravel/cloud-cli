# Laravel Cloud CLI

Deploy and manage applications on [Laravel Cloud](https://cloud.laravel.com) from the terminal: applications, environments, databases, caches, object storage, domains, WebSockets, queues and more.

It works with every stack Cloud runs: Laravel and Symfony, Node.js, Bun and Deno, Python, Go, Ruby and Rust.

## Requirements

- **Node.js 22+**
- **Git**, for repository detection, `deploy` and `ship`
- **GitHub CLI (`gh`) or GitLab CLI (`glab`)**, optional, only to create a repository from a directory that has no remote yet

## Installation

```sh
brew install laravel/tap/cloud
```

or with npm:

```sh
npm install -g @laravel/cloud-cli
```

To run it once without installing, as in a CI job:

```sh
npx @laravel/cloud-cli deploy
```

## Authentication

```sh
cloud auth
```

This opens a browser to sign in and stores one API token per organization in `~/.config/cloud/config.json`. Manage stored tokens with `cloud auth:token`.

### CI and other non-interactive use

Set a token in the environment. [Create one in the dashboard](https://cloud.laravel.com/docs/api/authentication#create-an-api-token).

```sh
export LARAVEL_CLOUD_TOKEN=your-api-token
cloud application:list
```

`LARAVEL_CLOUD_TOKEN` takes precedence over stored tokens and nothing is written to disk. An empty value counts as unset.

To store a token instead, pipe it so it stays out of the process list:

```sh
echo "$YOUR_API_TOKEN" | cloud auth:token --add -n
```

## Quick start

```sh
cloud ship          # create an application and deploy it
cloud deploy        # deploy an existing application
cloud deploy:monitor
cloud dashboard     # open the application in the Cloud dashboard
```

Link a repository to an application once and later commands stop asking which one:

```sh
cloud repo:config
```

Every command asks for anything you don't pass. Run `cloud --help` for the full list and `cloud <command> --help` for a command's flags.

## Scripts and agents

In CI, under a coding agent, when stdin isn't a terminal, or with `-n` / `--no-interaction`, every command prints JSON and never prompts. `--json` does the same anywhere.

```sh
cloud application:get my-app --json --fields=id,name,environments.name
cloud command:run production --cmd="php artisan migrate --force" -n | tail -n1 | jq .exitCode
echo "$VALUE" | cloud environment:variables --action=set --key=API_SECRET -n
```

`command:run` and `deploy` print a line of JSON each time the status changes, then how it ended on the last line. Both exit non-zero when what they ran failed.

- `--fields` filters the output by dot-separated paths. Unknown fields are ignored.
- Sensitive values (tokens, connection credentials, environment variables) are masked. `--show-sensitive` reveals them.
- Destructive commands need `--force` when nothing can ask for confirmation.
- Lists stop at `--limit` (default 1000, `0` for all) and warn on stderr when they stop short.
- Errors and warnings go to stderr as one line of JSON, so stdout always parses.

| Exit code | Meaning                                             |
| --------- | --------------------------------------------------- |
| `0`       | Success                                             |
| `1`       | Failure                                             |
| `2`       | Invalid usage                                       |
| `4`       | Authentication required                             |
| `5`       | The API rejected the input; stderr names the fields |
| `127`     | Unknown command                                     |
| `130`     | Interrupted                                         |

Install the CLI's skills for Claude Code, Cursor, Junie, GitHub Copilot and other agents with `cloud skills:install`.

When something got in the way (a wrong result, a confusing error, a docs gap, a missing endpoint), `cloud feedback "<message>"` tells the Cloud team. Pass `--type=question` for a question the docs could not answer, and `--tool=` or `--environment=` to say what it is about. Each organization and each user can send 20 a day.

## Shell completions

```sh
cloud completions
```

This supports zsh, bash and fish, and writes the script where your shell already looks.

## Development

```sh
pnpm install
pnpm dev <command>   # run from source
pnpm run verify      # build, lint, type check and test
```

## License

The Laravel Cloud CLI is open-source software licensed under the [MIT license](LICENSE.md).
