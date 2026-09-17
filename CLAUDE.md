<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

# Cloud CLI (TypeScript)

Port of `laravel/cloud-cli` (PHP, Laravel Zero) at `~/Dev/cloud-cli`. Internals are ours. The
public surface is a contract.

## Read this before you start

Traps that have already cost turns here:

- **`node bin/run.js` runs `dist`.** Editing `src` and testing that binary means testing the last
  build. Use `pnpm dev`. If a change "does nothing", check this first.
- **`oclif.manifest.json` outranks the `COMMANDS` map.** It is gitignored, written by
  `pnpm run build`, and once it exists oclif takes the command ids from it — including under
  `pnpm dev`. A newly registered command is simply "not a cloud command" until the next build.
  Nothing may be registered conditionally for that reason; hide it instead.
- **A flattened pty capture is not the screen.** It contains every frame ever written, including
  erased ones, so spinner frames and cleared tables look like they are still there. It cannot
  answer "is there a blank line here". Ask the user to look, or assert on component output via
  `renderToString`. Do not build a screen emulator; that was tried and was worse than useless.
- **My pty testing is often the thing that is broken.** `sleep` in an expect script does not
  drain the pty — expect only reads inside an `expect` command — so a frame big enough to fill
  the buffer blocks the child mid-write and the prompt looks frozen or the output looks lost.
  That cost ~20 tool calls chasing a raw-mode bug in oclif that did not exist. When a TUI result
  looks wrong, suspect the harness, give it one or two turns, then ask the user to run
  `pnpm dev playground:<thing>` and say what they see.
- **`expect` sends faster than the app starts reading.** Everything coalesces into one chunk and
  the whole script runs as a single event. Always `expect` a rendered string before sending keys.
- **The agent env vars are set in this session.** Any capture of the CLI will print JSON unless the
  expect script unsets `CLAUDECODE` and friends. Not a bug — that is `wantsJson` working.
- **The API answers some requests with a 302 to the web app** — a repository the organization
  cannot reach, for one. `fetch` follows redirects by default, which turns a meaningful 302 into a
  200 carrying a login page and an "unreadable response" error that says nothing. The client sets
  `redirect: 'manual'` and reports the destination. Never undo that.
- **Do not infer what the PHP does — read it. It is all in there.** Every id prefix is in
  `idPrefix()` on its resolver, every label in the enum's `label()`, every URL in the DTO's
  `url()`. Guessing has been wrong every time it has been tried this session: `dep-` for
  `depl-`, an id route for `Application::url()`, the status _value_ for the enum _case_ name.
  Verify against the spec at most; never in place of reading. `src/core/id-prefixes.ts` holds
  the prefixes so nobody re-guesses them.
- **The config directory is `$HOME/.config/cloud`, never `$XDG_CONFIG_HOME`.** The PHP's
  `ConfigRepository::getConfigDirectory()` reads `HOME`, then `USERPROFILE`, then the passwd
  entry — it has never looked at XDG. Honoring it here would put the two CLIs on different token
  files for anyone who sets it, which is exactly the compatibility the format exists for. The plan
  said otherwise and was wrong. To isolate a run, set `HOME`; both CLIs follow it.
- **Verify, don't infer.** `oxfmt --init` writes a near-empty file; that does not mean it has no
  options (it has Prettier's). A lint rule that produces no output may just need options, not be
  absent. Check the source or the docs before asserting.
- **Ground truth for PHP behavior is the PHP CLI**, run under a pty — not the renderer source.
  The source does not tell you about trailing spaces, and both times I read it instead of running
  it, I was wrong about the output.

## Commands

```sh
pnpm dev <command>      # from src
pnpm dev playground     # the UI components, each state, no API
pnpm run verify         # build + lazy-UI guard + vp check + tests
pnpm run fix            # vp lint --fix && vp fmt — order matters
pnpm run parity         # our --json vs the PHP CLI's
pnpm run audit          # the --json shape against the DTOs it was ported from
pnpm run api:generate   # normalize spec, regenerate src/api/schema.d.ts
```

`pnpm dev` only works because `tsconfig.json` sets **both** `outDir` and `rootDirs` — oclif maps
`commands.target` (`dist/index.js`) back to source through them. `rootDirs`, not `rootDir`, since
`rootDir` demands every included file live under it and we include `test`, `parity`, `bin`.

`fix` order: the blank-line fixer inserts newlines at column 0; oxfmt re-indents after.

## Harness snippets

**A stub API must serve `/api/...`.** `apiBaseUrl()` is `${baseUrl()}/api`, so a local stub that
matches on `/caches` or `/meta/organization` silently falls through to its catch-all and every
model comes back empty — blank names, null ids, and crashes further down that look like real bugs.
Several hours went into chasing those.

Token, without printing it:

```sh
TOKEN=$(node -e 'const c=require(require("os").homedir()+"/.config/cloud/config.json");process.stdout.write(c.api_tokens[0])')
```

Capture the **PHP** CLI's human output (needs a pty on stdin _and_ stdout, and the agent vars gone):

```tcl
foreach v {AI_AGENT CLAUDECODE CLAUDE_CODE CLAUDE_CODE_IS_COWORK CI GITHUB_ACTIONS} {
  if {[info exists env($v)]} { unset env($v) }
}
set env(LARAVEL_CLOUD_TOKEN) $token
spawn -noecho php cloud {*}$cmdargs
stty columns 120 < $spawn_out(slave,name)
expect eof
```

Drive our TUI — same preamble, then wait before typing:

```tcl
spawn -noecho npx tsx bin/dev.ts application:list
stty columns 120 < $spawn_out(slave,name)
expect "Viewing"
sleep 1
for {set i 0} {$i < 12} {incr i} { send -- "\033\[B"; sleep 0.15 }
send -- "\r"
expect eof
```

`env COLUMNS=` does not reach `process.stdout.columns` when stdout is piped. Resize the pty.

## The contract

The contract is what a machine consumes: `--json` shape, `--fields` paths (unknown fields ignored,
not an error), exit codes for command outcomes, and `~/.config/cloud/config.json`
(byte-compatible with the PHP CLI's, so both can be installed at once; a non-default
`CLOUD_BASE_URL` gets its own file keyed by host, which keeps staging tokens off production).

`wantsJson` = `--json` **or** non-interactive. Every command works headlessly.

`pnpm run parity` is the check. Human output diverges deliberately; JSON does not.

**This is the app now, not a port.** It is the primary one; the PHP CLI sunsets once this ships.
Matching it is no longer a goal in itself, the flow is being refined and smoothed, and it is
expected to drift.

**Every command is ported.** The PHP is no longer the source for anything — but it is still the
best reference for _why_ something is the way it is. What it is not, and has not been for a while,
is the specification.

What that changes, concretely: `audit:php` is gone, along with its `ALLOWED` map and the PHP
checkout in CI. It had done its job — a dropped `--copy-output`, three missing
`answered('Organization', …)` lines, two absent filter flags, eighteen missing aliases, four wrong
spinner labels, and the `websocket-cluster:create` body that would have 422'd on every run. Once
every command had been through it, what was left was a list of deliberate divergences growing by
one every time the app got better, which is a check measuring the wrong thing.

What has **not** changed is the contract. `pnpm run audit` is now just `audit:models`: it compares
what each model emits against the DTO it was ported from, using the `dtos` half of
`parity/php-contract.json` — a committed file, so it needs nothing beside this repo and it runs in
CI. That is the `--json` shape, the thing agents and skills actually read, and it is the half that
still has consumers. It found `command:get` emitting the command under the wrong key and dropping
`failure_reason` altogether.

So: human output is ours to make good. Machine output is a promise. Everything recorded below
about what the PHP does and why is still worth reading before changing something — it is the
reasoning, not a rule.

The design still has a spine, and it is in the Design section rather than in the PHP: which
questions get asked, in what order, with which component, what each defaults to, what is announced
and when. Changing that is a product decision — say so and wait, the same as before.

**Every command opens the same three lines, and the base class owns them.**

```ts
const { args, flags } = await this.parse(CacheGet)
const { ui, context } = await this.begin('Cache Details', flags)
```

`begin` is `open` then `connect`: `open(intro, flags)` records `parsedFlags` and draws the title,
`connect(ui)` builds the client and the `ResolverContext` every resolver takes. Destructure only
what the body uses. It replaced twelve lines in each of 103 commands, but the reason to keep it is
that it makes two conventions unforgettable rather than merely written down:

- **The intro comes above the client.** Resolving a token is a spinner and a picker, so being asked
  which organization before being told what the command is reads as a question with no heading.
  That was held by hand in 103 files.
- **`parsedFlags` cannot be missed.** `--fields`, `--show-sensitive` and `--force` reach the JSON
  emitter and the masker through it, and a command that forgot the assignment ignored them in
  silence. You cannot get a `ui` without handing the flags over.

Three commands call `open` and `connect` separately — `deploy`, `ship` and `deploy:monitor` — because
their slide-in belongs between the title and the client. Five never connect at all (`auth`,
`auth:token`, `completions`, `repo:config`, `skills:install`) and use `open` alone. Two more build
the client late on purpose: `instance:create` validates `--type` before anything is fetched, and
`repo:config` needs the Git root first and passes `ignoreLocalConfig`.

**`parse` stays at the call site**, and that is deliberate. It needs the concrete class to type its
own flags; a generic version in the base turns `flags.timeout` from `number` into `unknown` across
every command, which is the check that caught `min_replicas` going out as `"3"`. Overriding
`parse` to set `parsedFlags` was tried and abandoned for the same family of reasons — `FlagOutput`
and `ArgOutput` are not exported from `@oclif/core/interfaces`, so the override cannot be typed
without reaching into `lib/`.

**Examples go through `cli()`** in `src/core/examples.ts` — `cli('cache:get', 'cache:get my-cache
--json')`. `<%= config.bin %>` opened all 216 example lines; three still carry it inline, because
they pipe something _into_ the CLI and the binary is not at the start.

A command with no topic — `usage`, and `deploy` and `ship` when they land — is a file directly
under `src/commands/`, not a directory. `src/index.ts` is generated from both shapes.

Found by auditing while it existed, and still true — all five were things a person would notice:

- The dashboard URL is `Application::url()` — `{baseUrl}/{org.slug}/{app.slug}/{environment.name}`,
  not an id route. Writes re-fetch so the organization and environment are there to build it.
- A source provider the remote cannot answer is **asked for**, not defaulted to GitHub.
- Anything that costs a request says so: `spin('Fetching applications...')`.
- `application:update` reports changes for what the **flags** carried, before sending, not for
  everything it is about to prompt for.
- The "what do you want to update?" multiselect has no `required`; picking nothing is an error
  afterwards, with its own wording.

## Masking

Six things are masked, and the list is the PHP's: `ApiToken.token` (with a four-character suffix,
so two tokens stay tellable apart), `BucketKey.secretAccessKey`, `Cache.connection` and
`DatabaseCluster.connection` (by key, recursively), `Environment.environmentVariables`, and
`WebsocketApplication.secret`. `--show-sensitive` lifts all of it.

**`WebsocketApplication.key` is not masked, and must not be.** It is the public client key — the
Pusher-style one that belongs in front-end config — and masking it breaks
`websocket-application:get --json | jq .key`. Ours masked it for a while; the PHP never did.

**A field marked `sensitive` in a form is not quoted back on a headless failure.** The error
payload names the fields the API rejected _and the values that were sent_, which is right for a
name and wrong for a secret, since that payload lands in CI logs. The PHP echoes both. Mark the
field — `secret:create`'s value, `secret:update`'s, `environment:variables`' — and it reports
`*****` instead.

`test/unit/masking.test.ts` covers the key pattern, the suffix rule, nested-map recursion, and
both sides of the headless payload. Most of that only fires on a path nobody reaches by hand.

Found by the third audit pass, once `audit:models` existed:

- **`command:get`/`:list` emitted the wrong key.** The PHP's `CodeExecution` DTO reads
  `attributes.code`; the API sends `command`, so the PHP's `code` is always empty. Ours keeps the
  key the contract advertises and puts the real value in it, and adds the `failureReason` the port
  had dropped. The PHP also prints an `Updated At` row from a property the DTO does not have —
  always blank, so it is gone.
- **`websocket-application:get` was missing the nested `server`.**
- **`bucket-key:create` printed nothing after creating a key.** That block is the only time the
  secret access key is ever shown; the API does not return it again.
- **`managed-queue:failed-jobs` had no row actions.** It is the only command in either CLI with
  keys other than Enter — `r` retry, `d` delete, Enter for the detail list — so `DataTable` grew
  an `actions` prop and `dataTable()` an overload that returns which key was pressed. The other
  twenty-one callers want only the row and are untouched.
- **`background-process:get` was missing its `info` line.**

Found by the second audit pass, after the write surface landed:

- **A flag-driven update confirms first.** `runUpdate` asks "Update the cache?" when flags decided
  what changes and `--force` was not passed; working through the multiselect is already deliberate
  enough, so that path skips it. `CloudCommand.confirmUpdate` takes the resource name spelled out,
  the way the PHP derives it from the class name — `database cluster`, `websocket application`.
- **`bucket-key:get`, `database-snapshot:get` and `websocket-application:get` re-fetch.** What a
  list gives back is a summary: no secret access key, no snapshot status, no websocket key or
  secret. The PHP resolves and then fetches again, and so do we.
- **Resolver wording falls out of the label, and the label is what the command calls the thing.**
  A bucket key is `Bucket key`, so it is fetched as `bucket keys` and missing as `No bucket keys
found.` — the same noun the confirmation and the success line use. `Resolvable` still takes a
  `words` object, for the departures a lowercase label cannot give: `WebSocket cluster` keeps its
  capital, `background processes` its plural, and a database cluster shows as `Database`.

  It used to be deliberately irregular, mirroring the PHP — `Key` fetched as `keys` and missing as
  a `bucket key`. Once the confirmations and success lines settled on one noun per resource, the
  resolver was the only place still using three.

Departures from the PHP that were deliberate, with the reason. Still true, still worth knowing:

- **`websocket-application:update` sends what it asked for.** The PHP prompts for allowed origins,
  ping interval and activity timeout, then builds a request carrying only the name.
- **`application:update` prompts for the Slack channel.** The PHP defines the field — so it appears
  in the multiselect — and resolves it by resending the value it already had.
- **A boolean previous value reads as `true`/`false`.** `setPreviousValue(bool)` lands in a
  `?string`, so the PHP prints `1` or nothing at all.
- **`database:open` percent-encodes the credentials.** The PHP uses `urlencode`, which writes a
  space as `+` — a literal plus in a URL's userinfo. Generated credentials never contain one.
- **`auth:token --remove` labels each token with its organization.** The PHP's picker labels every
  option with the raw token: they share a prefix, run past the width of the box, and are not
  tellable apart. Costs one `GET /meta/organization` per stored token on that path, which is what
  `--list` already pays.
- **A token the API rejects does not take the whole command down.** The PHP lets the 401 out of
  `organization()`, so `auth:token --list` fails outright — and the dead token is exactly the one
  you were trying to find. Ours leaves the Organization cell empty.
- **The organization is chosen once per process, not once per command.** `$this->call('cache:get')`
  builds a fresh command, so the PHP runs the whole token ladder again: the picker a second time,
  plus one `/meta/organization` per stored token to build it. Opening a row in a `*:list` is one
  piece of work and gets one answer — `chosen` in `src/core/token.ts`. `--organization` and
  `ignoreLocalConfig` are a different question and are never served from it.
- **Headless `managed-queue:create` does not install the AWS SDK.** Prompts falls back to a
  confirm's default when nobody is there, so the PHP takes silence for yes and runs
  `composer require`. The queue is created either way.

Every ported command now carries the PHP's whole flag surface. The last two to land, and where
their machinery lives:

- `environment:update` — `--database-id`, `--cache-id`, `--websocket-application-id`, in
  `src/core/attachments.ts`. Each is two questions where there is a choice to make and one where
  there is not: a database lives in a cluster and a websocket application in a websocket cluster,
  so the parent is only asked about when more than one has anything in it. An environment with
  something attached can also detach, which is what the empty option means.
- `application:update` — `--avatar` and `--source-provider`, in `src/core/avatars.ts`. The avatar
  is a **second request** after the PATCH, multipart, wrapped in its own spinner. `.ico` and `.svg`
  icons are not offered: the PHP converts them through Imagick, and Node has no equivalent without
  a native dependency — which is exactly what the PHP does when Imagick is absent, so the API
  already sees this behavior. Stock Laravel icons are skipped by digest against
  `assets/stock-avatars/`.

Deliberate divergences, agreed with Joe — do not "fix" them back toward the PHP:

- **The intro comes first, above the client.** The PHP runs `ensureClient()` above `intro()`, so
  with several tokens stored you are asked which organization before being told what the command
  is — and the token lookup is a spinner and a picker, which is a long time to stare at a question
  with no title over it. Ours opens with the title in all 91 commands that resolve a client.
  `ip:addresses` and `repo:config` already did. A consequence worth knowing: a run that cannot
  authenticate now prints the title and then the error, where the PHP prints only the error.
- **`environment:list` draws the Application box once, not twice.** The PHP announces it from the
  resolver and then again from the command, only suppressing the first when a select was shown.
- **The table is a scrolling viewport**, built from the official `DataTablePrompt`, not the cloud
  fork's paged one with `Page 1 of 1` and a keybinding hint line.

### Quirks kept on purpose — these look like bugs

- `Arr::undot([])` json_encodes as `[]`, so a filter matching nothing emits `[]`, not `{}`.
- `Environment.branchId` is never populated. Always null.
- `application:list` includes less than `application:get`, so `defaultEnvironmentId` is null there.
- Agent detection is presence-based: `CLAUDECODE=""` and `CURSOR_AGENT=0` both count.
- `RequestData::filter()` strips only null, so no field can be cleared by sending null.
- `skills:install --json` exits 0 even when every skill was skipped, because `outputJsonIfWanted`
  exits `SUCCESS` before the failure branch. The payload names the skipped ones either way, and an
  exit code is contract.

## `deploy` and `ship`

They call each other, which is why they landed together: `deploy` with nothing to deploy to hands
off to `ship`, and `ship` ends by handing off to `deploy`. Neither is finishable alone.

**An ending is an ending, not an error — and that is two fixes, not one.**

`this.exit()` throws oclif's `ExitError`. `CloudCommand.runSubcommand` catches it around a nested
command so a subcommand that finished normally does not arrive in the caller's `catch`: zero
returns, non-zero stops the caller with the same code. **Every `*:list` → `*:get` hand-off uses it**
— sixteen of them went on calling `this.config.runCommand` directly for a while, which is what the
rule was written about.

That alone was not enough. `catch` itself did not recognise an `ExitError`, so **any** `this.exit()`
from a command body — the seven direct call sites, and `runSubcommand`'s own — fell through to the
unexpected-error branch and drew `✘ EEXIT: 1` _underneath_ the message the command had already
printed, with an offer of a stack trace for something that is not a bug. On a `--json` run it
appended `{"error":true,"message":"EEXIT: 1","code":"command_failed"}` to stderr.

Narrow on the class, never on the exit code: every `CLIError` carries `oclif.exit`, defaulted to 2,
so matching on that would swallow real errors instead. oclif's own renderer returns `''` for an
`ExitError`, which is the tell that it means "already handled".

Reproducing it needs a terminal — `dataTable` returns null when stdout is not a TTY, so the
hand-off never runs headlessly and no feature test could reach it. `ip:addresses --region=nowhere`
is the one path that reaches a bare `this.exit()` without a TTY, which is where the regression test
lives.

**`ship` emits its summary _before_ handing off.** `deploy` ends the process on a JSON run, so
anything written after the hand-off is only ever seen when nobody is reading it as data.

**`deploy` polls on two clocks.** The PHP loops every 900ms and calls the API every third pass, so
both numbers fell out of one `usleep` and neither was chosen. Split, each can be the right size:
the display is a clock showing whole seconds so it ticks at 1000ms, and a status does not move
faster than a few seconds so it is re-read every third tick. The view redraws at the spinner's 80ms
either way — the tick is only how often the text it draws changes. Headless it emits a line per
status _change_, not per tick, so a CI log gets four lines rather than a thousand identical ones.

**`ship -n` provisions billable infrastructure** — an application, a database cluster, and a
WebSocket cluster if Reverb is installed. That is what the command is, and the flags are how you
say which.

**`deploy -n` does not, and that is a deliberate break from the PHP.** With no application for the
repository the PHP runs `ship`, so a `deploy` in a CI job against a checkout Cloud does not know
would quietly create a database cluster. Deploying and creating an application are different
decisions and only one of them was asked for, so ours emits
`{"status":"redirect","command":"ship"}` and exits non-zero. A script that does want the hand-off
can read that line and take it. Interactively the question can simply be asked, so it is.

The two paths through `ship` are genuinely different commands wearing one name. Interactively it
asks what to switch on, offering Octane, Inertia SSR and WebSockets only when `composer.json` has
the package. Headlessly it decides: scheduler on, Octane if present, a database cluster at the Dev
preset, WebSockets if Reverb is installed. `--database` takes a word (`postgres18`, `mysql`) rather
than a type name, because the PHP's values baked the version in and the API has since split them —
`ALIASES` in `src/core/provision.ts` maps a word to a type and a major, and the major is a filter
over the versions `/databases/types` actually offers, so `--database=postgres18` keeps working the
day 19 replaces it.

**Attaching a database that was created moments ago can answer "please wait a few seconds".** That
is the cluster still settling, not a rejection, so it is retried rather than reported — there is
nothing for anyone to do about it.

`src/core/env-file.ts` subtracts Laravel's stock `.env` keys from the project's, so the multiselect
offers what someone actually added. Pushing a local `DB_HOST` of `127.0.0.1` would be worse than
useless.

### `deploy:monitor`

The same events as `deploy`, watched rather than started. It is the first live view that takes
input, and the split it settles is the one every monitor after it should copy: **the component
owns the clock and the keys, the caller owns the fetching.** `DeployMonitor` takes a `poll`
closure and knows nothing about deployments beyond what it draws — which is the PHP's own seam,
since `MonitorDeployments` takes a `getDeployment` closure too, and it is what makes
`playground:monitor` and the tests possible with no API behind them.

**A finished deployment goes in `<Static>`.** Ink writes those above the live frame once and never
redraws them, and they survive the unmount — so a session that watched three deployments leaves
three boxes on the timeline. The PHP repaints a single "last deployment" box every frame, so a
session that saw three ends with a record of one.

**The monitor reports what it watched.** A latest deployment that had already finished when the
command started counts as nothing happening, so it never opens on yesterday's deployment drawn as
though it had just landed. That is the PHP's rule and it is worth keeping: only a deployment seen
running is followed by id, and only one followed by id can finish.

**The give-up clock restarts whenever something is happening**, which the PHP's does not:
`autoExitAt` is set once in the constructor and never reset, so it counts down on screen during a
deployment while the exit can only fire when idle — a countdown that reaches zero and does
nothing. Here it is an idle timer, so `Stops watching in 04:32` appears only when there is nothing
to watch, and the line is true whenever it is on screen.

Two divergences, both because watching is passive:

- **No `ensureRemoteGitRepo`.** There is nothing here that needs somewhere to push to, and
  offering to create a GitHub repository because you asked to look at an application is a question
  nobody invited.
- **No hand-off to `ship`.** The PHP offers it when the repository has no application. `deploy`
  asks because deploying is the intent; a monitor that provisions a database cluster is a
  surprise, and the PHP's own path ends the monitor anyway — `ship` deploys, and then there is
  nothing left to watch. It says what is missing and stops.

`--timeout` is new, in seconds, default 300. A watch that runs unattended wants to say how long it
is prepared to wait, and it is the one number here anyone would want to change. Zero means "do not
wait", not "do not look": the headless loop takes one look before it consults the clock.

**`ui.deployMonitor` cannot run beneath another view.** Its promise is resolved by the component,
so a call that did not own the screen would draw nothing and wait for ever — where `spin` and
`task` simply run their work undrawn. It is a command's whole body, never a step inside one, so it
throws rather than making that possible.

## `command:run`

**A bespoke monitor prompt was not needed, and `ui.task` is why.** The PHP has `MonitorCommand`
and its renderer — 172 lines drawing a spinner, a label and an elapsed clock — which is what
`task` already is. So the poll loop runs inside one, `log.status` carries
`00:04 Running`, and the _same loop serves the headless path_, because `task` hands a run with
nobody watching a no-op logger. `deploy` established that shape; this is the second command to
take it, and no monitor after this should hand-roll a frame either.

The ending is a `callout` typed by the outcome, carrying the command in backticks, how long it
took, the exit code, the output and the failure reason. The PHP's box drops `failure_reason`
entirely.

**`commandStatusLabel` was wrong and had been since it was written.** `CommandStatus::label()`
titles the enum's _case_ name, and these case names are bare — `SUCCESS`, `RUNNING` — while the
values carry a `command.` prefix. Ours titled the whole value, so `command:get` and `command:list`
printed `Command success` in a row already labeled Status. The label is the last dotted segment.
**`DeploymentStatus` must not be given the same rule**: its case names carry the prefix, so
`deployment.succeeded` really does read "Deployment succeeded".

**`emitJsonAndExit` takes an exit code now.** A command can finish cleanly while what it _ran_
did not, and those are different things: the payload is still the command, and the code is its
outcome. Everything else leaves the parameter alone and succeeds.

**`--copy-output` has never worked headlessly in the PHP.** It sits below `outputJsonIfWanted`,
which exits — and headless always wants JSON, so that branch is unreachable. Ours copies before it
emits and says so after the callout, which is the only order that works on both paths.

`src/core/artisan.ts` reads the local project's commands so the prompt can complete them, and it
does that **only when the checkout is the application's own** — by `.cloud/config.json` first,
then by the git remote matching `repositoryFullName`. Completing `php artisan` against somebody
else's project would offer commands the environment does not have, which is worse than offering
none. `php artisan list --format=json` with no shell and a five-second timeout: it boots the whole
framework, so a project that hangs on boot must not take the prompt down with it — and for the
same reason it runs under a spinner rather than in the gap before one.

**`--history` seeds the prompt, it does not answer it.** The pick is a list of what has been run
here before and the autocomplete opens on it, because the reason to reach for history is almost
always to run something _like_ the last thing.

## `environment:logs`

**`<Static>` replaces the most fragile code in the PHP.** `renderDirectly()` rewinds three lines
and erases downward — a hard-coded footer height that corrupts on a resize or on any log line long
enough to wrap. Ink writes a static item once, above the live frame, and never touches it again:
the lines land in the terminal's own scrollback and the footer redraws on its own. All the cursor
arithmetic goes.

**Tailing follows `meta.cursor`, not a moving window.** The PHP re-asks for a whole `from`/`to`
window every ten seconds and then sets `from = to` for the next pass, so every boundary is a
chance to see a line twice or miss one — what `from` and `to` are inclusive of is the API's
business and nothing in the CLI knows. The response already carries a cursor for exactly this, so
the first call establishes the window and every call after it hands the cursor back. With no
boundary to trip over the interval can drop to three seconds, which is what makes it feel like a
tail.

**Dense lines, not a box per entry.** The PHP draws every log as a titled box, which for an access
log is a box containing nothing but its own title and footer — two lines of frame per request. A
log stream is the one place in this design where scanning beats framing, so an entry is a header
line and whatever it has to say after or under it:

```
2026-09-16 08:49:12 UTC INFO [ACCESS] GET /checkout · 200 · 12ms
2026-09-16 08:49:15 UTC INFO [APPLICATION · production] User logged in
2026-09-16 08:49:17 UTC ERROR [EXCEPTION]
  Call to a member function format() on null
  RuntimeException (500)
```

The channel sits in the bracket beside the type because it says which log this is, the way the
type does — a bare `orders` hanging under the message reads as part of it. The message sits beside
the header **only while it fits there**: wrapped, a trailing message continues at the left margin
and stops looking like it belongs to the line above, so anything that would wrap goes underneath,
indented, where the association is drawn. Same measure-first rule as a callout's `Link`.

Wrapping is Ink's, not `wrapProse`, for `DataList`'s reason: a log message is machine text —
a stack trace, a JSON record — where the spacing is part of what is being read.

**Carbon's permissive parsing does not survive, and should not.** `CarbonImmutable::parse()` takes
`yesterday`, `2 hours ago` and `last tuesday`, and silently guesses at anything else. Nothing in
JS does that, and owning a natural-language date parser to keep four spellings working is not a
trade worth making. `--from` and `--to` take an absolute moment or a relative shorthand — `30m`,
`2h`, `3d`, `1w` — and anything else is refused with the list. A relative `--from` counts back
from `--to` rather than from now, which is the only reading that makes the pair useful.
`src/core/time-window.ts`, with its own unit test.

**An initially-empty window does not end a `--live` run.** The PHP returns before it starts
tailing, so pointing `--live` at a quiet environment exits immediately. That one is a bug, not a
contract.

What _is_ contract, and is kept: the empty payload is `{"logs": []}` where a window with something
in it is a bare array, and the run exits 0 — `outputJsonIfWanted` returns before the PHP reaches
its own failure code, so only a human ever sees the non-zero one. Here the accident is the better
behavior anyway; a quiet window is not a failed command.

The spec offers `type`, `query`, `case_sensitive`, `whole_word` and `instances[]` on this
endpoint, and the PHP's _client_ models `type` and `query` — but no command has ever passed them,
so neither does ours. `--type` and `--query` are the obvious next flags here.

## `tinker`

**A code execution is not a command.** They look identical and they are separate resources with
separate endpoints — `POST /environments/{environment}/code-executions` and
`GET /code-executions/{codeExecution}`, ids prefixed `cexe-`. Neither is in the spec and neither
ever will be: `CodeExecutionController` is `#[ExcludeAllRoutesFromDocs]` in the Cloud application,
so `src/api/undocumented.ts` is their permanent home rather than a placeholder. They do share
`CommandStatus`, which is why `statusIsFinished` takes a status rather than a model.

**`CodeExecutionResource` has no `code` attribute.** The snippet is not on the resource at all, so
the PHP DTO's `code` is always the empty string. `tinker` knows what it submitted, so the model
takes the code from the caller and fills in the one thing it is certain of. That is a hand-rolled
model for the same reason `environment-log.ts` is one: no resource type in the generated schema
means nothing for `ResourceOfType` to resolve.

**It stops when the execution finishes, not only when output arrives.** The PHP polls until
`output` stops being null, and `CodeExecution::output()` returns null until the log file exists —
so a snippet that finished having printed nothing is waited on until `--timeout` runs out. Either
ending is an ending.

**A rejected snippet is a message, not an end.** In a session the 422 is printed field by field
and the loop goes on, which is the whole point: being told the code was invalid and handed back to
it beats being returned to the shell. `CreateCodeExecutionRequest` also rejects on `global` —
no active deployment, a deployment in progress, a stopped environment — and those come back
through the same path.

`--editor` opens a scratch file and runs it every time you save. The editor map is Laravel's
`ResolvesDumpSource` table, ported to `src/core/editors.ts`: they are URL schemes, so opening one
is `openUrl` and nothing else — no subprocess, no `$EDITOR` handoff, no suspending the terminal.

**`--editor` takes an optional value, and oclif cannot.** The PHP writes `{--editor=}`, which
Laravel makes optional-valued, so bare `--editor` means "whichever one I already use" — `VISUAL`,
then `EDITOR`, then a picker. oclif rejects a string flag with nothing after it before the command
sees it, and the nearest spelling it does accept, `--editor=`, is not something anyone would guess.

So `valuelessEditor` rewrites the one unambiguous case in `argv` before the parse: a bare
`--editor` that is last on the line or followed by another flag becomes `--editor=`. **Only that
case.** `--editor env-1` is left alone, because the parser reads it as a value and taking it for a
bare flag would silently ignore what was asked for — a named editor nobody has, with an error
naming it, beats an editor nobody asked for. Unit-tested in `test/unit/valueless-editor.test.ts`.

A separate `--default-editor` was tried and removed the same day. It existed only because the bare
form did not work; once it did, the second flag was a third spelling of one thing.

`src/core/tinker-file.ts` watches the file, and **its numbers are the PHP's evidence, not ours**:
500ms before the first look, 100ms between looks, and a two-second window in which a recent save
keeps the session alive even when nothing holds the file open. Whether an editor keeps a
descriptor open is a per-editor question nothing here can answer from first principles, so the
check is ported as it stands — `lsof`, then a `/proc/*/fd` scan on Linux, and "always open" on
Windows, where only deleting the file ends the session.

### An open question: `command:*` and the wrong DTO

`parity/php-contract.json` says `command:get`, `:list` and `:run` declare `App\Dto\Command`, and
`tinker` declares `App\Dto\CodeExecution`. They are different shapes. Ours went the other way:
`src/models/command.ts` is the `CodeExecution` shape, and `scripts/audit-models.mjs` maps it to
`CodeExecution`, so the audit has been checking it against the wrong DTO and passing.

Checked against `Command`, our model emits `code` where the wire and the DTO both say `command`,
and is missing `updatedAt`, `environment`, `instance` and `initiator`. The note in the third-audit
list above — "`command:get` emitted the wrong key" — conflated the two DTOs; `CommandResource` in
the Cloud application does send `command`, so there was never a wrong key to fix.

That is a `--json` contract decision, not a bug to quietly correct, so it is written down here and
the mapping is left pointing at `CodeExecution` with the question beside it. Recording it as an
accepted divergence would be a lie.

## Commands that write

`src/core/form.ts` holds a command's inputs and the loop that runs it again when the API rejects
one. The whole body goes inside `form.submit(...)` and is re-run on a 422: fields that already
resolved return instantly, and only the ones the API named are asked again, seeded with the value
that was rejected.

```ts
const name = await form.field('name', {
  prompt: (current) =>
    ui.text({ label: 'Name', defaultValue: current ?? fallback, required: true }),
  fallback: () => fallback, // headless only; may be async
})
form.declare('root_directory') // never asked for, but a 422 can still name it
```

- **`field()` returns the value.** The PHP prompts and then reads it back by string key; here the
  value is typed from the prompt's return and a typo is a build error.
- **Keys are the API's field names** (`root_directory`), so an error maps onto a field with no
  translation. A scoped field matches on its unscoped name too, which is what lets a nested
  resource inside `scope()` be corrected at all.
- Headless with errors writes the structured stderr JSON including the offending values, exit 5.
  Same failure twice with nothing promptable — a plan restriction — stops instead of replaying.
- **Update commands are a list of field descriptors.** Flags pick which ones change; pass none and
  a multiselect asks. See `application/update.ts` — the list drives the prompts, the change report
  and the request body at once. `fieldsToChange` returns `fromFlags` as well, which is what
  `confirmUpdate` needs. A command with a single field has nothing to choose between: prompt it
  directly, as `bucket-key:update` and `domain:update` do.
- **`flagIsDefault` means the flag seeds the prompt rather than answering it.**
  `background-process:create` gives every worker setting a flag default and still offers them for
  editing. Port of `ValueResolver::shouldPromptOnce`; first pass only.
- **`form.value(key)`** reads back what a field resolved to, for a payload assembled from fields
  that may or may not have been asked about. Everything else should take `field()`'s return value.

`sodium_crypto_box_seal` has no Node equivalent, so `src/core/sealed-box.ts` builds one on
`@noble/*`: an ephemeral X25519 pair, a BLAKE2b nonce over both public keys, XSalsa20-Poly1305.
A wrong nonce or shared key is a secret Cloud silently cannot decrypt, so
`test/unit/sealed-box.test.ts` hands each box to PHP's `sodium_crypto_box_seal_open` — the only
check that means anything, since nothing can open its own sealed box. Imported dynamically from
`secret-key.ts` to keep the crypto off every other command's startup.

## Completions and skills

`completions` generates the scripts from `this.config.commands` rather than writing one that calls
back into the binary on every keystroke, which is what Symfony's `DumpCompletionCommand` does in
the PHP. zsh, bash and fish, in `src/core/completions.ts`. Two things bite:

- **oclif lists an alias as a command of its own _and_ on the command it points at**, so a naive
  walk emits `app:create` three times. Key them by id.
- **zsh's `_arguments` needs a `\\` on every line but the last.** `zsh -n` catches a missing one;
  nothing else will.

**`@oclif/plugin-autocomplete` was removed, on purpose.** oclif does ship completions, so this is
not an accident — three things made it the wrong fit. Its command is called `autocomplete`, which
is not the name the contract promises. It has no fish, and powershell _errors_ on a `:` topic
separator, so it covers two of our three shells. And it installs into oclif's own cache directory
to be sourced from your rc file, where the PHP writes into the directory the shell already reads
(`/opt/homebrew/share/zsh/site-functions`, `~/.config/fish/completions`). Reusing just its
generators was the other option: only `ZshCompWithSpaces` is exported cleanly and it is the wrong
variant for `:`, while the colon and bash generators are instance getters on its hidden
`autocomplete:create` command. Do not add it back without re-reading this.

`@oclif/plugin-commands` stays — `cloud commands --json` is what the surface diff reads.

**`@oclif/plugin-not-found` was replaced too**, by `src/hooks/command-not-found.ts`. A mistyped
command is the most common error anyone hits and it was the only one drawn by something other than
us: a warning _and_ an error for one event, in oclif's `›` chrome, outside the timeline. Dropping
the plugin also took `@inquirer/prompts` with it — a second prompt library reading stdin and
writing stdout beside Ink is the interleaving problem that made this a one-renderer CLI. The hook
is declared in `package.json` under `oclif.hooks` with a `target`/`identifier` pair, resolved the
same way `COMMANDS` is, so it survives bundling. Exit code is 127, the shell's for a command that
does not exist.

Its suggestion is capped at an edit distance of `max(2, length / 3)`. Without a cap, `cloud xyzzy`
offers whatever happens to be least unlike it, which reads as a guess rather than a correction.

`skills:install` downloads `laravel/agent-skills` from GitHub at run time; the skills are not
vendored here. Verified byte-identical against the PHP's install, including the skip and `--force`
paths.

## Opening a repository

`dashboard` and `browser` need somewhere to deploy from, so `src/core/remote-repo.ts` offers to
create it: `git init` if needed, then a repository through `gh` or `glab`, then commit and push.
`src/core/repository-creators.ts` is the two drivers, and only lists one when its CLI is both
installed and signed in. Self-hosted GitLab is absent on purpose — with no remote yet there is no
host to point `glab` at.

`application:create` imports this trait in the PHP and never calls it. Do not port it there.

**`dashboard` honors its `{application}` argument.** The PHP takes it and then calls
`environment()->resolve()` with nothing, so the argument does nothing at all.

Region lookups are three modules, not one, because the PHP treats them as three things and the
audit reads imports: `cache-types.ts` is `/caches/types`, `regions.ts` is `/meta/regions`, and
`default-region.ts` is `DeterminesDefaultRegion` — the reason a create command that never mentions
applications still fetches them.

## Signing in

`auth` serves one page on localhost and waits for Cloud to redirect the browser back to it with a
one-shot code, which is exchanged for one API token per organization.

- **The port is not incidental.** `findAvailablePort` scans upward from 49513 rather than asking
  the OS for any free port: the number is sent to the API to build the redirect URI, and Cloud may
  only accept ones it knows. Do not "simplify" it to `port: 0`.
- **The success page answers with `Connection: close`** and the server waits for the response to
  finish before closing. Tearing the socket down as soon as the code arrives is a connection reset
  where a success page should be — `test/unit/auth-server.test.ts` caught exactly that.
- Tokens are stored keyed by organization, so signing in again replaces that organization's token
  rather than stacking a second one beside it, and a stored token the API no longer accepts is
  dropped on the way past.
- `writeWarningJson` puts `{"warning":true,…}` on stderr — a warning is not a failure, and
  `auth:token --add` uses it to say the environment variable outranks what was just saved.

**The organization is announced whenever it was chosen, and only then.** A stored token per
organization means picking a token is picking an organization — so the picker says which one, and
so does the default `repo:config` wrote, even though nobody was asked. With a single token nothing
was decided and there is nothing to report. `announcedOrganization()` in `src/core/token.ts` records
it, and `announceOrganization` skips when it is already set: the five list commands that name the
organization up front used to draw the box a second time, and pay for a second
`/meta/organization` to do it.

**A fetch by id goes through `nullIfNotFound`.** "No such thing" is an answer, not a failure, and
every resolver's `fetchOne` wanted the same try/404/rethrow. It lives in `src/api/errors.ts`, next
to the error it recognises — which is also why it needs no dynamic import, where each hand-written
copy had one for no reason.

```ts
const fetchCache = (context: ResolverContext, id: string): Promise<Cache | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/caches/{cache}', {
      params: { path: { cache: id } },
    })

    return data === undefined ? null : CacheModel.fromResource(data.data)
  })
```

**Narrow, always.** Null only for a 404; anything else is the caller's. A blanket `catch` here is
what made the PHP report an expired token as "not found".

Twelve copies, two of which were already local helpers — `resolve-bucket.ts` and
`resolve-websocket.ts` had each independently extracted it and neither had generalised it, which is
the usual sign that it belongs one level up.

`findApplication` in `src/core/resolvers.ts`: the API only knows ids, so a name has to be found by
listing. Falls back **only** on a 404, unlike the PHP's blanket catch, which reports an expired
token as "not found".

## Never cast a request body

**`body: { … } as never` switches off the only check that reads the spec.** Seventeen commands
did it, and that is how `websocket-cluster:create` came to omit a required `type` and 422 on every
run. Without the cast the compiler says so directly. It also catches a misspelled key, a string
where the API wants an integer, and a value outside a closed enum — all of which were reaching the
API instead.

`src/api/requests.ts` is what to reach for instead:

- **`RequestBody<path, method>`** — the body a call actually takes. Declare it on the object a
  command assembles. `Record<string, unknown>` is _accepted_ by any all-optional request shape, so
  a PATCH body typed that way is not checked at all; naming the type is what makes the spec
  load-bearing.
- **`oneOf(allowed, value)`** — narrows a string off a flag or a prompt into a closed enum, and
  returns `undefined` when it is not in the list, so a bad `--flag` is caught here rather than by
  the API.
- **`asInstanceSize`, `asClusterConfig`** — the two places a cast is still right, each confined to
  one field and each with the reason written at the definition. `/instances/sizes` answers with a
  bare string while the request wants an enum of seventy literals, and a database cluster's config
  is described by the API at run time. Everything else is checked.

**A body built from a table of field descriptors gives each descriptor a `write`.**
`body[field.key] = value` cannot be typed — a union key makes the assignable value `never` — and
the descriptor is where the field's own type belongs anyway. That is also where a string off a
flag becomes the number the API expects: `instance:update` was sending `"3"` for `min_replicas`
where the PHP sends `3`, and nothing but this would have found it.

## Invariants

- **JSON runs never load Ink.** `CloudCommand.ui()` returns `headlessUi`, a no-op surface, so
  commands call `ui.intro(...)` unconditionally. `Ui` is `Omit<typeof import('./output.js'), …>`
  — derived, never restated, so a new prompt cannot be half-wired. `pnpm run check:lazy-ui` fails the build on a static import of
  ink/react/yoga. It inspects import _statements_ — deps are external and never inlined.
- **Generated types stay behind `src/api/`.** `schema.d.ts` is the wire format (`attributes`
  optional, `included` an `anyOf`). `src/models/` maps it to what we print.
- **Only `src/ui/output.tsx` writes human output to stdout.**
- **Five directories, named for what they hold.** `api/` the wire, `models/` the shapes we print,
  `ui/` human output, `commands/` the surface, `core/` the machinery they all stand on. The plan
  drew a tree mirroring `app/` — `services/`, `support/`, `enums/`, `forms/`, `resolvers/` — and
  most of it was empty scaffolding advertising a structure nobody had committed to. Do not add a
  directory for a layer; add one when there are files to put in it.

## Design

Everything is one timeline: a dim-to-gray rail down the left, blocks hanging off it, one blank rail
line between each. The rail opens with `╭` on the first block and closes with `╰` once at process
exit — **not** per command, so a command that runs another still reads as continuous work. A blank
line sits either side of the pair: the cap would otherwise butt against the command someone typed,
and the closing cap against the next shell prompt. Both are written by `openTimeline` and the exit
handler, so they cost a JSON run nothing.

**Neither cap takes a rail line beside it.** `╭` sits straight on the first block and `╰` straight
under the last. A rail line is the spacing _between blocks_ and a cap is not a block — one under
the last block made the two ends asymmetric and read as the timeline having something more to say.

**`Intro` is the one note that draws itself.** It opens a command, so it reads as a header rather
than as a glyph and a message: `▐` in place of the rail glyph, then cyan fill the width of the
title. It is named for what it is, not for how it currently looks — the fill is an implementation
detail and the next treatment goes in the same place. `▐` is a right half block, filling from the cell's midpoint — exactly where `│`
draws its line — so the rail continues into the banner and the fill meets it with no seam. `▌`
would leave a gap. Two spaces before the title puts it in the same column as every other label on
the timeline. `Gutter` takes `flush` for this: a one-column gutter with no connector, the third
thing in the design that paints its own left edge.

`Gutter` owns the rail. The status glyph sits in the rail's first row and the rail continues
beneath it, so the glyph substitutes into the line rather than sitting beside it.

**A note wraps to a measure, not to the terminal.** `BOX_WIDTH` clamped to the terminal, the same
width every box takes — so a paragraph on a 200-column terminal stays readable instead of running
the whole screen, and a run reads as one column of text whether it is drawing notes or boxes.

**And it breaks on tokens, so some things never break.** Ink hands a `<Text>` to `wrap-ansi` at
`hard: true`, which cuts anything longer than the line — a URL or a `php artisan` command lands
with a newline through the middle and cannot be copied out of the terminal in one piece. Nesting a
`<Text>` around it does not help; Ink flattens Text children into one string before wrapping, so
there is nowhere to opt out. `wrapProse` in `src/ui/wrap.ts` breaks the line itself instead, on
tokens, and two things are one token however long they are:

- **a backtick pair**, which already means "this is code" everywhere here and already renders cyan
  — marking something up and asking for it to stay whole are the same intent, so no call site
  needs a new argument;
- **anything that looks like a URL**, because nobody writes one meaning for it to be broken.

A token wider than the measure gets a line of its own and Ink breaks it there as a last resort,
which beats a sentence with a URL chopped through the middle of it. That is `breakLongWords: false`
in every other wrapper's vocabulary: a word is never broken to make room beside other words, only
when it alone is longer than the line.

**Adjacency survives tokenizing.** Splitting on the atomic pattern cuts the string either side of a
match, so punctuation that followed one started a token of its own — and rejoining with spaces
turned ``run `cloud deploy`, then`` into ``run `cloud deploy` , then``. A part that does not begin
with whitespace continues the token before it. `wrapLines` in the same file is
the other kind of wrapping — character-exact slices so a textarea cursor maps back onto a row and
column — and the two must not be confused.

`callout` is the long-form sibling of `note`: a titled box for a message with steps in it, where
`note` is one line. **It knows its own measure**, so its text wraps the same way a note's does —
`contentWidth` on `TitledBox` is everything but the right border, exported so the box and anything
that has to wrap inside it agree, and each list marker's width comes off that before its text is
wrapped. Until it did, a URL in a callout was cut wherever the line ran out. It takes the same four types the glyph table gives a note — `info`, `success`,
`warning`, `error` — so a box and a line mean the same thing. `deploy` ends on a `success` one:
the URL is the part anyone came for and it deserves a frame rather than the tail of a sentence. Port of Prompts' `Callout`, which **the PHP CLI has never called** — so there
is no flow to match here and nothing to diff against. Content is a string, or a list of parts
built with the factories in `src/ui/elements.ts`:

```ts
ui.callout(
  'Your application is ready',
  [
    'Nothing is deployed yet. Push a commit to `main`.',
    heading('Deploy it'),
    numbered(['Run `cloud deploy`.', 'Watch it with `cloud deploy:monitor`.']),
    keyValue({ Region: 'us-east-2', Environment: 'production' }),
    link('https://cloud.laravel.com/docs/deploying', 'Deployment docs'),
  ],
  { type: 'warning', info: 'app-a2249faa' },
)
```

`elements.ts` is plain tagged data and holds no Ink, so a command imports it statically and a JSON
run pays nothing. Backticks in any text render cyan. Four things this got wrong first:

- **`⚠` in the title is dropped.** Status is the rail glyph in this design, the way `Note` does it,
  and the border stays `RAIL_COLOR` — it is the timeline's, not the block's. The title takes the
  color, which is what `TitledBox.titleColor` is for.
- **A list item is a marker column beside a growing text column**, so Yoga gives the hanging indent
  and it survives a resize. The PHP wraps every line by hand and pads the continuations.
- **No `flexBasis={0}` on that text column.** It is load-bearing in `TitledBox`'s rule and wrong
  here: a zero basis makes Yoga size the column from nothing and every line comes out one
  character wide.
- **A link that does not fit puts its URL on the next line.** The fallback for a terminal with no
  hyperlink support is `label url`, and Ink would cut the URL wherever the label happened to end —
  half a URL cannot be copied. Measured first, it stays on one line while it fits and takes a line
  of its own when it does not.
- **A link's OSC 8 goes on through `<Transform>`, never into the text.** Ink's wrapper counts
  escape bytes as visible characters, so a hyperlink written into the string overruns its box —
  which is what the first attempt did. `<Transform>` runs after Yoga has measured and wrapped, so
  the escape costs nothing; it runs once per line, so a label that wraps becomes one link per line
  rather than a broken one. `ink-link` is the cue for this, but **do not copy its fallback**: it
  appends the URL inside the transform, which overflows for the original reason. Ours asks
  `supports-hyperlinks` first and prints `label url` as ordinary text when the terminal cannot
  take a link, so the extra text is still measured.

`table` is the static sibling of `dataTable`. A cell may hold several lines; `subtext: true` dims
every line after the first, which is how `usage` hangs a description under a value. Off by
default — `cache:types` stacks a list of regions in one cell and they all carry the same weight.
A stacked cell in the last row ends without the trailing blank line the others need, since the
table draws no row separators.

**Both tables are sized to their content and only clamped by the terminal.** Four short columns
stretched across 200 columns read as a rule with words at one end, and that is as true of the
interactive one as the static one — a viewport is about height, not width, and the scrollbar and
footer sit at the right edge wherever it is.

`DataTable` needs floors the static one does not, because its chrome lives in the frame: the title
in the top border, the footer in the bottom, the search line inside. A box narrower than its own
title reads as broken in a way a slightly-too-wide one does not. The footer floor is sized to the
**widest footer those rows could produce**, never the one showing — the text gains `" results"`
while you filter, and sizing to the current one would reflow the box as you type. Its column widths
come from all rows for the same reason.

Two things the static table depends on, both of which were wrong until it had no slack to hide
them:

- **The header separator row must be exactly as wide as a content row.** It closes with `┤`, so
  the last column emits no rule of its own. One column over and Yoga pays for it by shrinking the
  cells, which silently eats a `┼`.
- **`computeColumnWidths` never returns more than its budget.** Prompts applies the header floor
  _after_ the proportional shrink, so headers alone can push the total back over — which overflows
  the box, wraps every row and drops the cell padding. Ours shaves the widest column until it
  fits, header floors included: a truncated header beats a wrapped row.

**`TitledBox` is the template for every boxed component.** Do not hand-roll borders. It gives a
title in the top border and a right-aligned footer in the bottom border — a shape Ink's `<Box>`
cannot produce, since a border draws as a unit and nothing can be painted over it. Anything that
needs a frame goes through it: the answered value, the data table, and the prompts and monitors
still to come.

Pass `isBox` to `Gutter` for a boxed child. The box then drops its own left border and uses the
rail as its left edge, joined at the bottom by `├` — one line, not two parallel ones. Always give
`TitledBox` an explicit `width`; without one the rule blows past the terminal (see `flexBasis`).

A scrollbar is **its own line, inset one column from the right border** — never the border itself,
which is what `DataTable` did first and was wrong. Thumb `┃` in cyan on a `│` rail, then a space,
then the border. That space is the box's padding, the way Prompts' `DrawsBoxes` pads its body.

The box's bottom border is the only line under the content — `DataTable` had a second rule closing
its columns and it read as a double border. The column dividers just meet the border.

**A textarea opens with the cursor at the start; a text input opens at the end.** That looks
inconsistent and is not. The textarea's viewport opens at the top, so a default long enough to
scroll left the cursor on a row nobody could see, and the first arrow key scrolled the box to catch
up — the field appeared to jump the moment you touched it. A single-line input has no such gap: it
scrolls horizontally _with_ the cursor, so what you are shown and where you are typing never
disagree. Starting at the start is also what a pre-filled field is for — the value is there to be
read and edited, and the top is where you read from.

**One function owns the screen, and `spin` and `task` both go through it.** `withScreen` claims,
mounts, runs the work and releases however it ends. They each had their own copy and `task`'s
forgot to release, so the first task in a run left the screen claimed for ever and every prompt
after it was refused with "Cannot ask … while another view is on screen". `ship` found it — it
creates the application under a `task` and then asks what to enable — and `deploy`'s failure path
had it too, between `updateCommands` and "Re-deploy?". The counter is bookkeeping and bookkeeping
belongs in one place, where it cannot be half written.

Nothing in `test/` can reach it: `spin` and `task` return early when stdout is not a TTY, so the
claim is never taken. `playground:task` ends on a confirm for exactly this reason — the sequence
that broke is the one it draws.

Shared across the interactive components: `ui/keys.ts` (one stdin callback is rarely one
keypress), `ui/scroll.ts` (window and thumb maths) and `ui/truncate.ts`.

**The cap is written by whatever draws first, live view or static block** — `openTimeline()`,
called by every `render()` as well as by `writeOpener`. Leaving it to the first `writeBlock` was a
real bug: resolving the API token is a spinner and then a picker, and it runs _before_ the intro in
every command, so with several tokens stored the whole token prompt hung in space with no rail
above it and the cap only appeared once the picker cleared. The settled output is the same either
way, which is why it survived every capture — what differs is everything you watch on the way
there.

**The cursor stays hidden from the first mount until the process ends.** Ink shows it when a view
unmounts and hides it again on the next mount, so a command that closes a spinner and opens a
prompt blinks one at you in between. Nothing here wants the terminal's own cursor — a text prompt
draws its own as an inverse block — so `close()` re-hides it and the exit handler restores it.

**Nothing slow may sit between two mounted views.** It renders as a dead pause with no spinner
over it, which is the most broken-looking thing the UI can do. If work has to happen between
blocks, put it under a `spin`. Three have turned up so far, all the same shape — a request nobody
thought of as one:

- `resolveApiToken`'s local `.cloud/config.json` lookup, which costs a dynamic `import('./git.js')`
  and a `git rev-parse`. A third of a second, after the token spinner closed. It runs inside that
  spinner now, in parallel with the token fetch.
- `resolveEnvironment`'s re-fetch after a pick. What an application carries is a summary, so
  anything chosen from that list is fetched again whole — bare, between the picker collapsing and
  whatever the command draws next.
- `announceOrganization`, which sits between the intro and the table in six list commands.

`slideIn` hangs off the rail too, **under the intro rather than above it**. The PHP writes it as
loose art above everything, which is two departures at once: nothing else in this design sits
outside the rail, and art with no title over it is a riddle — the banner is what names the command,
so it goes first and the art answers it. The rail line above the art is written before the
animation mounts, so it arrives in its final place instead of shifting down once it settles.

**`slideIn` draws nothing rather than wrapping.** `computer` is up to 9 columns a letter, so
`EYES ON THE *SKY*` needs 87 and wrapped at the default 80 — six rows of rubble, which is what the
PHP does too. `fontFor` returns null when the message will not fit and the art is skipped: it is
decoration, and the command it announces reads the same without it. So `deploy` and `ship` keep
theirs down to 72 columns and `deploy:monitor` loses its below 87.

**A 3x5 fallback face was tried and dropped.** It fit the worst case in 57 columns, but three
columns a letter is not enough to keep the glyphs readable, and unreadable art is a worse answer
than none. Do not reach for a narrower face again.

**An intro is the command, spelled out — imperative for doing, a noun for showing.** `Create
Cache`, `Delete Domain`, `Verify Domain`, `Run Command`; then `Cache Details` for a `*:get` and a
bare plural for a `*:list`. Title Case throughout.

| kind                                       | shape              | examples                                                |
| ------------------------------------------ | ------------------ | ------------------------------------------------------- |
| create, update, delete, any action         | `Verb Resource`    | `Create Cache`, `Pause Managed Queue`, `Attach Secrets` |
| `*:get`                                    | `Resource Details` | `Cache Details`                                         |
| `*:list`, and any table that is not a list | plural noun        | `Caches`, `Instance Sizes`, `Failed Jobs`               |

It used to be the gerund — `Creating Cache` — for 38 of the 46 write commands, with eight
imperatives among them. Either is internally consistent and the imperative was chosen: a banner is
a title, and the gerund also echoes the spinner two lines below it, which says `Creating cache...`
about the one second that is actually creating anything. The reads did not move.

Two titles that are not a verb or a resource: `Tinker` and `Usage`, where the command _is_ the
noun. One that is neither shape: `bucket:list` said `Object Storage Buckets`, the API's internal
name for the resource, where every other bucket command says "Bucket" — now `Buckets`.

**"Laravel Cloud" appears in two titles and nowhere else** — `Deploy Application to Laravel
Cloud` and `Ship Application to Laravel Cloud`, where it names the destination rather than the
product. Everywhere else the banner is already the Laravel Cloud CLI, so it was padding on the
longest titles in the set: `auth`, `auth:token`, `ip:addresses` and `dashboard` dropped it.

**A boolean is asked as a verb phrase ending in a question mark.** `Enable auto upgrade?`,
`Make cache public?`, `Store data in the EU?`, `Add, commit, and push your files?` — the verb is
the question, so nothing is spent getting to it.

Three shapes went: a bare noun (`Is public`), a noun with a mark (`Public?`, `Auto upgrade
enabled?`), and a wrapper around the verb (`Do you want to store data in the EU?`, `Would you like
to create a repository?`). The wrappers are the padding the prose rules exist to cut, and the bare
noun made `cache:create` and `cache:update` ask the same setting two different ways.

**The field descriptor's `label` is not the prompt, and stays a noun.** It names the field in the
"What do you want to update?" multiselect and in the change report, where a question would read as
an instruction — so `cache:update` carries `label: 'Auto upgrade enabled'` beside
`ask: … 'Enable auto upgrade?'`. Both are right; they are answering different questions.

**Punctuation follows what the line is doing.** A line that is a sentence ends in a full stop —
every `success`, every `warning`, every `error`, every `info`. A line that ends by handing over
something to read or type does not: a colon and then the thing (`Add the following to
\`~/.zshrc\`:`, `Could not push: <git's stderr>`), or a spinner's `...`. Nothing else.

That settled three splits at once: errors were 50/50 on the stop, `info` mixed all three endings,
and `completions` said "reload your shell" three different ways in one command. Errors also read
"Could not …" rather than "Failed to …" — one verb, and the shorter one.

**`src/core/remote-repo.ts` was the file that missed every pass**, because it is reached only from
`dashboard`, `browser` and `ship` in a directory with no remote. It still said
`Repository created: <url>` — the shape removed everywhere else — and `Files committed
successfully.` after `successfully` had gone. Worth checking it whenever copy moves; nothing else
lives down that path.

**Backticks are read wherever a person is shown a string they might type back** — prose, a
callout, a note, a box title, a spinner label, a task label. `CodeSpans` in
`src/ui/components/Code.tsx` is the one implementation; `Prose` used to own a private copy of the
pattern, and a confirm's label rendered the backticks as literal characters because a label is a
`TitledBox` title, not prose.

**It styles the text _around_ the spans, not a wrapper over them.** Chalk nests, so a cyan span
inside a `dimColor` parent comes out dim cyan — which in a box title is barely a tint. Passing
`dim`/`color` down to the plain parts leaves the name at full strength inside a title that stays a
label:

```
◆  Delete cache `sessions`? ──────────────────────╮
   └ dim ────┘ └ cyan ────┘└ dim
```

So the same name reads the same in the question and in the answer:

```
◆  Delete cache `sessions`?
✔  Cache `sessions` deleted.
```

That replaced three quoting styles in one class of string: `'name'` in most confirmations,
`"name"` in `bucket:delete`'s spinner, and nothing at all in `environment:variables`'
`Delete FIRST_ONE, SECOND from production?`. Confirmations also name the resource the way the
success line does now — `Delete bucket key …` where it used to say "key", `Delete database
snapshot …` where it used to say "snapshot".

**A command's last word has one shape: ``Noun `name` verbed.``** Noun first, the handle in
backticks, the verb as a past participle, a full stop. ``Cache `sessions` created.``,
``Domain `example.com` deleted.``, ``Managed queue `orders` paused.``

It was measured against Laravel rather than invented: of the 95 `components->info(...)` lines in
Illuminate, nearly all end in a stop, 25 wrap the identifier and exactly one quotes it, and none
uses a colon. The one departure is `successfully`, which 36 of them carry and none of ours does —
the line already opens with a green `✔`, so the word restates the glyph. Backticks rather than
Laravel's `[brackets]` because backticks already mean "this is a name" here and render cyan, so
the handle is picked out of the sentence instead of merely bracketed in it.

Before this there were three shapes at once — `Cache created: sessions`, `Bucket deleted`,
`Managed queue 'orders' paused` — plus a full stop on six of the fourteen deletes and none of the
creates. All three came straight from the PHP CLI, which had already left the framework's
convention; human output is ours, so none of it was contract.

What this pins:

- **A delete names what it removed.** It used to say only what kind of thing it was, one line
  after a confirmation that named it.
- **The handle is whatever the resource's `dataList` leads with** — `name`, a secret's `key`, a
  background process's `command`. A deployment has no handle at all, so it and `command:run
--no-monitor` use the id, which is the thing you go on to poll with.
- **A message that is also a `--json` payload is split.** `environment:variables` and
  `auth:token --add` emit the string they print; the backticks and the stop belong to the human
  line only, and the payload is left alone.
- `destroy()`'s `json` and `done` are already separate fields, so the same split is free there.

Left alone on purpose: the four commands whose last word is a bare URL (`application:create`,
`application:update`, `dashboard`, `browser`) — the URL is the message, not a sentence about one —
and `ship`'s `Shipped!`.

**There is no `outro`.** The PHP ends every command with one: an empty `outro('')` draws the rail
line and the closing cap, and a `CommandFinished` listener fires one for any command that did not.
Here the cap is written once at process exit, so an empty outro had nothing left to do — that was
123 call sites saying nothing. The seven that did carry a message turned out to be doing `success`'s
job in `outro`'s clothes: `repo:config` said `outro('Configuration saved to …')` while `completions`
said `success('Completion script written to …')`, and `dashboard` ended on `outro(url)` while
`application:update` ended on `success(url)`. Which one a command reached for depended only on what
the PHP happened to use in that file, so the distinction carried no meaning and is gone. A command
that has a last word says it with `success`.

**`searchable` is a request, not an instruction.** `select` and `multiselect` turn it on only from
ten options up — below that the whole list is already on screen and `/ Search` is a line and a
keybinding spent filtering four items. It lives in `output.tsx` so the threshold is written once
and both prompts agree on it, not because a call site could not work the length out itself.

**A `*:list` is `browse`.** Emit, say so when there is nothing, draw the table, open what was
picked — seventeen commands, one method on `CloudCommand`:

```ts
await this.browse(ui, caches, {
  label: 'Cache',
  empty: 'No caches found.',
  id: (cache) => cache.id,
  columns: CACHE_COLUMNS,
  opens: 'cache:get',
})
```

The reason it is worth a helper is not the ~20 lines each. It is that `choose` in `resolve.ts`
builds the _same_ table from the same `Columns` — same rows with the id in front, same `describe` —
so the two can no longer drift, and picking a resource looks the same wherever you are asked.

**`announce` follows `opens`.** A table that hands off to a detail view must not collapse into a
box, because the `dataList` a line later says all of it again; a table that is the outcome must.
That rule was written down and then held by hand seventeen times; now there is nowhere to put the
exception. Leave `opens` off and the table announces itself — `secret:list`,
`environment-secret:list` and `dedicated-cluster:list` are the three with nowhere to go.

`scope` carries the ids a detail command needs before the row's own, for the resources nested
under a parent — `database:get` takes the cluster first. `describe` is the one escape hatch, and
`deployment:list` is its only user: a deployment has no name, so its id is the handle and the
started-at trails as the qualifier.

`managed-queue:failed-jobs` stays hand-written. It is the only table in either CLI with keys other
than Enter, and row actions are not a thing `browse` has a concept of.

Converting it turned up that **`command:list` had no empty case at all** — it drew a table with
headers and no rows where every other list says `No commands found.` There was nowhere to put that
in `browse`, which is the point.

**Picking a resource looks the same wherever you are asked.** `application:list` drew a table
while `application:get` with no argument drew a searchable select — same task, two experiences, and
the select was missing the columns that tell similar names apart. A `Resolvable` now carries
`columns`, and `resolve.ts` draws the table when a resource defines them.

**One column definition per resource, read by both.** `CACHE_COLUMNS` lives beside the cache
resolver and is used by `cache:list` and by the picker. Before, each list command spelled its
headers and rows out inline and the resolver knew nothing about them — two places to drift.
Nine resources have them: application, cache, bucket, domain, secret, database cluster, instance,
background process, websocket cluster.

**The short nested ones stay on the select, deliberately.** An environment list is usually two
rows, and a viewport with headers and a scrollbar for two rows is worse than a select. Resolvers
also nest — `instance:get` resolves an environment first — so tables everywhere would open two
full-height viewports back to back. `columns` is optional for exactly this reason.

Not done, and each for its own reason: `deployment` has its own picker in `resolve-deployment.ts`,
and `managed-queue:failed-jobs` has row actions the generic resolver has no concept of.

**Errors are drawn in the timeline like everything else**, by `CloudCommand.report`. They used to
be rethrown to oclif — ` › Error:` chrome, no rail, and a full Node stack under `pnpm dev`, since
`bin/dev.ts` passes `development: true`. That covers every `failAndExit`, every `CloudApiError`,
and anything unexpected. An unexpected one keeps its stack, but behind `DEBUG` — a stack trace is
not an error report anyone can act on, and the line above it says how to get one.

**Nothing announces what it is about to spell out.** A `*:list` table that opens a detail view
does not collapse into a box, and a `*:get` does not announce the resource whose fields it is
about to list — the `dataList` a line later says all of it, with the name first. Sixteen tables and
fifteen `*:get` commands pass `announce: false`. What still announces: a table whose selection goes
nowhere (`secret:list`, `instance:sizes`, `ip:addresses` and two others), where the box is the
outcome, and a **parent** resolution — `bucket-key:get` names the bucket, because the key's details
do not.

**An empty list is not a failed lookup.** A resolver that finds nothing says `No snapshots found.`,
not "Unable to resolve snapshot: Provide a valid snapshot ID or name" — advice nobody can take when
there is nothing to name. All four resolvers returned `null` for both cases, so the caller could not
tell them apart; the empty one throws now.

**And it is drawn as a warning, not an error.** `CloudError` carries a `tone`, because how a thing
is drawn is not the same question as how it exits. Nothing went wrong — there simply are no
snapshots — so it gets the same `▲` that `database-snapshot:list` has always used for the same
sentence. The exit code still differs, and should: `list` found nothing and succeeded, `get` could
not do what was asked. **The glyph follows the situation, the exit code follows the outcome.**

The message is `No ${words.plural} found.`, and `plural` defaults to the singular with an `s` on it
— which is how `background process` had been rendering as `background processs` in the spinner and
the multiple-found error for as long as it has existed. Check the plural when adding a resource.

**A flag names a setting, not an API field.** Scale to zero is one thing to a person and two
fields to the API — `hibernation_timeout` on an app cluster, minutes of quiet; `sleep_with_app` on
a worker, which follows the app cluster down. `instance:update` has already resolved the instance,
so it knows which question to ask and asks only that one: `--scale-to-zero`, taking minutes or
true/false depending on what the instance is. Two flags for two fields would have made everyone
learn the split to use either.

The same rule is why the four type-specific settings are filtered rather than always offered.
`UpdateInstance` runs hibernation, Octane and Inertia inside `if ($instance->type === APP)` and
unsets them for everyone else, and `sleep_with_app` is excluded for anything but a service — all
silently, 200 with nothing changed. Each descriptor carries the types it applies to; a flag naming
one the instance does not have is refused with a sentence, not dropped.

**Where the API groups a list, the group is the answer — do not flatten it and guess it back.**
`/instances/sizes` sends `general` and `managed_queue`, and they are not interchangeable: a create
naming a size from the wrong group is refused with "The size value is invalid." and no reason.
`fetchInstanceSizes` flattened them, so `managed-queue:create` re-derived the split from an
`mq-pro` string prefix — a rule copied from the PHP, written before the current generation of
managed-queue sizes existed, and by now selecting exactly the six deprecated sizes most
organizations may no longer create. `instance:create` and `instance:update` had it from the other
side and offered every queue size to instances that can never take one. The group is asked for by
name now and the flat list is gone.

**And say what a size is.** The tier is in `label` and the hardware in `description`, and each
alone leaves duplicates in the picker — a Flex and a Pro of the same shape both read `1 vCPU · 1
GiB RAM`, and both generations of managed-queue size read `256 MiB`. `sizeOption` prints all three,
with the name last, because the name is what `--size` takes.

**A model field that comes from a relationship needs that relationship in the `include`.**
`timacdonald/json-api` serializes relationships `->only($this->requestedIncludes($request))`, so a
resource fetched without `?include=` has no `relationships` key at all — not empty, absent. An id
the model declares and the fetch never asks for is permanently null, and nothing in the response
says so. Eight models were in that state; `environment:update` was the one it broke rather than
merely blanked, since it reads `cacheId` and friends to decide what is attached.

So: when a model grows a field off `relationships`, add the include to **every** fetch that feeds
it, list and detail both. Bound the cost — single objects always, unbounded collections only where
something needs them (`deployments` and `secrets` are includable on an environment and stay out).
And check the spec first: `/caches/{cache}` has no `include` parameter at all and
`/environments/{environment}` does not offer `domains`, so those two stay empty whatever we do.

**A nested resource resolves its parent through `scope`, never inside a fetcher.** `Resolvable`
takes an optional `scope`, and `resolve.ts` runs it immediately _before_ each spinner rather than
inside one. Seven resolvables used to resolve their parent inside `fetchOne` or `fetchAll` — which
the resolver wraps in `spin` — so `database:get` opened the cluster picker under a live spinner.
That is the one thing the UI genuinely cannot do, and it is what the nested-prompt guard was built
to catch; it caught this on its first real outing.

Memoize the scope (`src/core/memoize.ts`): the fetchers ask for it again and a parent must not be
resolved twice, least of all asked about twice. It stays lazy — an identifier that needs no parent
never triggers it — which is why the call sits at each spinner rather than once at the top.

**The id path only resolves the parent when `idNeedsScope` says so**, which is a database and
nothing else: there is no `/databases/{database}`, so even a known id is found by listing its
cluster. Every other scoped resource has an endpoint that takes the id alone, and stopping to ask
which environment first is a question with no purpose — a fatal one where nobody can answer it.
That is how `domain:update` came to end on "Multiple environments found": it re-fetches by id,
non-interactively, and the resolver resolved a parent the request does not take.

**An empty list and an empty _filter_ are different answers.** `fromRepository` matches the
applications against the checkout's git remote, and handing its result to `pick` made "this repo is
not a Cloud application" — which is most repos — throw `No applications found.` and take down every
command that resolves one. No match returns null so the cascade goes on to the full list; only the
list itself being empty is the empty-list case.

**`announce: false` silences the pick as well as the announcement.** A resolver has two ways to
show what it landed on: `answered()` when it worked the value out, and the picker collapsing into
that same box when a person chose it. The flag used to cover only the first, so passing it to a
command that opened a picker did nothing at all — `environment:get` draws the same fields in its
`dataList` a line later and had no way to stop saying them twice. `select` and `dataTable` take
`announce` now, and every resolver threads it through.

**A masked field is masked so it can be shown.** `bucket-key:get` masks the secret access key and
then prints it, which is the pattern; `cache:get`, `database-cluster:get` and
`websocket-application:get` masked a connection or a secret and then never put it on screen, so the
masking only ever affected `--json`. All three show it now, `recordLines` in `format.ts` turning a
passed-through record into `key  value` lines after `maskSensitiveKeys` has been over it.

**A detail view has to carry what another command points at.** `deploy`'s failure hint says to
check the build and deploy commands with `environment:get`, and `environment:get` did not list
them. Same shape elsewhere: `command:get` read `failureReason` and never showed it, so a failed
command gave you a status and an exit code and no reason; `managed-queue:pause` could pause a queue
and `instance:get` would not say it was paused; and `environment:variables` could add, change and
delete variables that nothing could display. When a command tells someone to go and look
somewhere, check that the something is actually there.

Type-specific rows are filtered, not always drawn — `instance:get` adds the queue state only for a
managed queue, for the reason `instance:update` filters its settings.

**`Domain.dnsRecords` was permanently empty, in `--json` too.** `dns_records` is an object keyed by
stage — `ssl` an array, `dcv`/`origin`/`origin_cname`/`pre_verification` each a single record or
null — and the model read it with `undeclaredArray`, which answers `[]` for anything that is not an
array. The PHP passes the value through untouched and was unaffected. The feature test agreed with
the reader and with nothing else, which is the fourth time a hand-written fixture has done that:
the shape here came from `DnsRecordSet` in `~/Herd/cloud`.

**A `dataList` leads with the human handle, then the id.** The name is what someone recognizes;
the id is a qualifier. That is already the grammar of the `answered` box drawn directly above it —
value in the box, identifier trailing dim in the bottom border — and of every table's `describe`,
which reads `{ value: row[1], info: row[0] }`. Opening with `ID` contradicted both. The three
resources with no name lead with whatever their table already collapses to: the command for a
background process and a `command`, the status for a deployment, which has no handle at all.

**A timestamp shown to a person reads `2026-09-16 08:49:12 UTC`** — the `dateTime` picker's own
shape, with seconds, so a moment reads the same whether you are typing one or looking one up. `dateTime` in
`src/core/format.ts`, and every human column goes through it — `dataList` rows, table cells, the
deployment picker's labels. The PHP prints `toIso8601String()`, which is a machine's format in a
human's column, and `--json` still sends exactly that, because it is contract.

**It stays in UTC and says so**, for the same reason the picker below does: Cloud runs in UTC, so
converting what is read while leaving what is written is how you copy a time out of `command:get`
and restore to the wrong hour. It is also built by hand rather than through `toLocaleString`, whose
output shape moves with the runtime's ICU data. Null passes through, so the list draws its own dim
`—` instead of a green one — `x.createdAt ?? '—'` at a call site was the wrong color as well as
the wrong place.

**In a `dataList` it carries how long ago it was, trailing dim**: `timestamp()` rather than
`dateTime()`, giving `2026-09-16 08:49:12 UTC 3 hours ago`. The absolute value is the fact and the
relative one is usually the question — whether a deployment finished before or after something else
is a subtraction nobody should be doing in their head. It is the suffix because that is already the
grammar for a qualifier here, the way an id trails a name. **Detail views only**: a table column
would have to carry both in one cell and neither would fit, so tables and picker labels stay on
`dateTime()`.

The wording — `just now`, `4 minutes ago`, `in 30 minutes` — is `relativeTime` in the same file,
and `src/ui/moment.ts`'s `relative` delegates to it so the picker's footer and every printed
timestamp cannot drift apart. The picker floors both sides to the minute before calling, which it
needs and nothing else does. `relativeTime` counts years; the picker's own table stopped at months,
which would have read a two-year-old bucket as `24 months ago`.

**`dateTime` is a bounded moment, edited a field at a time** — not a calendar grid. Browsing
months is the wrong shape for the only thing a timestamp is ever wanted for here: restoring a
database to just before something broke. That answer is always near now and always inside a
retention window, so the useful control is a field you nudge with the distance from now spelled out
in the footer.

```
◆  Restore to ──────────────────╮
│  2026-09-09 13:36             │
├──────────────────  6 days ago ╯
│  ↑↓ change · ←→ move · digits type
```

Left and right move between the fields, up and down change the one under the cursor, digits type
into it and carry on to the next when it fills. Every change is clamped into `[earliest, latest]`,
so **an invalid moment cannot be submitted** — there is no validation and no error state. Stepping
wraps within a field and never carries: nudging the hour past midnight must not silently move the
day, which on a restore is the part you were sure about.

**The hint names the direction and the bound**, because neither is visible otherwise. The prompt
opens on `latest`, so `↑` does nothing at all from the starting position — and anyone who reads
`↑` as "earlier", the way it works in a list, finds a control that appears broken and concludes it
cannot go back at all. The footer says how long ago the _current_ value is and never where the
bottom is, so the hint carries that too: `database-restore:create` names the cluster's retention,
since that setting is what decides the window.

**Floor the bounds.** They arrive from `new Date()` and carry seconds; the moments never do.
Compared directly, a window of exactly one day measures as slightly less than one, so stepping the
day back lands a few seconds outside it and the field grays out with a whole day of history sitting
there — which is what `retention_days: 1` did.

**A field the window cannot move through is skipped and drawn dim.** This was the first version's
worst bug and it read as randomness: with a week of history, a step on the year or the month always
lands outside the window and is pinned to a boundary, so `↓` on the month jumped seven days at once
and `↑` anywhere did nothing at all, because the prompt opens on `latest`. `movable` asks whether a
step stays inside the window; the cursor skips the fields that fail, and they render dim so the
control shows what it can change:

```
7 days of history    {2026-09-}16 08:49        ← braces mark dim
400 days              2026-09-16 08:49
6 hours              {2026-09-16 }08:49
```

**It works in UTC, and says so.** Cloud runs in UTC, so every `created_at`, `started_at` and
`failed_at` the API sends is UTC and the CLI prints them unconverted. A local-time picker would
mean the one field you _type_ a timestamp into disagreed with every field you _read_ one from —
which is how you restore to the wrong hour after copying a time out of `command:get`. The ` UTC`
in the value is a dim label, not a field the cursor can reach.

`toDate` builds with `Date.UTC`, and everything that turns a moment back into a `Date` must go
through it. The component originally called the `Date` constructor in `onSubmit`, which reads its
arguments as local time: the prompt showed `14:12 UTC` and posted `18:12Z` on a machine in EDT.
The test pins it, and `TZ=Asia/Tokyo vp test` is the way to catch that class of bug.

Minute resolution, and `relative` floors both sides to the minute — comparing a secondless moment
against a `now` that has seconds opens the prompt on "now" and calls it 55 seconds ago.

**Point-in-time is a property of the database type, not of its config.** `DatabaseType::
supportsPitr()` is `false` for `laravel_mysql` and true for everything else — MySQL's
`retention_days` governs _snapshots_, and the API rejects a `restore_time` for it outright. So
`database-restore:create` offers the choice only when the type keeps history, and a MySQL cluster
with no snapshots is told to take one rather than shown a picker that cannot produce a valid
answer.

`supportsPointInTime` mirrors that rule, and mirroring is the weak part: **`supports_pitr` and
`earliest_restore_time` are both Dashboard-only**, so the public API says neither. Worth asking for
on the public resource — until then this is a hard-coded rule of exactly the kind that has drifted
twice already in this file, and the API stays the authority.

`database-restore:create` is its one caller, in place of the ISO 8601 text field it used to ask
for. The window comes from the cluster's `config.retention_days`, because **the real bound —
`earliest_restore_time` — is on the Dashboard resource and not the public API**. That makes it an
approximation, generous at the far end: a cluster younger than its retention has less history than
this, and the API decides. `retention_days: 0` is a real setting rather than a missing one — the
Neon Dev preset ships it — and means there is no history at all, so the command says so instead of
opening a picker that cannot produce an answer the API would take.

The arithmetic is in `src/ui/moment.ts` so it can be tested without a terminal, and all of it is:
short months, leap days, wrapping, clamping and the relative phrasing. The component only moves a
cursor and draws.

`answered()` is the canonical resolved-value presentation: label in the top border, identifier in
the bottom. A selected table row collapses into exactly this box, so a value reads the same however
it was arrived at — picked from a list, passed as an argument, or resolved from config. New
resolvers should land here too.

The surface has one shape per kind of call, so a new one has nowhere to be inconsistent:

| kind            | shape                        | examples                                                                               |
| --------------- | ---------------------------- | -------------------------------------------------------------------------------------- |
| writes a block  | positional                   | `intro(message)`, `answered(label, value, info?)`, `callout(label, content, options?)` |
| asks a question | one options object           | `text({…})`, `select({…})`, `dataTable({…})`                                           |
| wraps work      | subject first, callback last | `spin(label, work)`, `task(options, work)`                                             |

No `with*` or `run*` prefixes — the noun is the call. `dataTable` is interactive and `dataList` is
static, which is the vocabulary the PHP's 22 call sites already use.

Color carries meaning, so keep it:

| role                                | color                              |
| ----------------------------------- | ---------------------------------- |
| rail, box borders, connectors, caps | `RAIL_COLOR` (gray / `90`)         |
| labels, box titles, trailing ids    | dim (`2`)                          |
| values                              | green                              |
| intro and active/search state       | cyan                               |
| status glyphs                       | per `glyph` in `src/ui/glyphs.tsx` |

Glyph shape carries prompt state, color carries severity — so the two stay independent:

| glyph | means                              | color  |
| ----- | ---------------------------------- | ------ |
| `•`   | a note, nothing is being asked     | cyan   |
| `◆`   | a prompt waiting on an answer      | cyan   |
| `▲`   | a validation error, or `warning()` | yellow |
| `✔`   | answered, or `success()`           | green  |
| `✘`   | canceled, or `error()`             | red    |

The PHP draws the pending state yellow. Here yellow already means a validation error and a
warning, and a question nobody has answered yet is neither — so only the shape changes. Dropping
`◆` entirely was worse than either: a cyan `•` then meant both "here is a note" and "answer me".

**A link is cyan and underlined.** Cyan alone is not enough: a bare URL announces itself, but a
label like `Deployment history` does not, and a terminal that has hung a hyperlink off it gives no
hint of its own. Where the terminal cannot take a link the label keeps the underline and the URL
follows it dim, so the underline always marks the part that is the link.

**`info` has no text color.** It carries instructions — "add this to your `~/.zshrc`" — and prose
belongs in the reader's own foreground. It was green, which is the color of a _value_, and that
made `info` and `success` read as the same kind of thing.

**An absent value is dim, not green.** `DataList` draws `—` for null; in the value color that
reads as "here is a value: —".

**A `dataList` value wraps with Ink, not `wrapProse`, and that is the exception.** A value is
often machine text — command output, a connection string, a stack trace — where the spacing is
part of what is being shown, and `wrapProse` rejoins tokens with single spaces, so it would
silently reflow a migration listing into a paragraph. What the list does need is an explicit
width: left to the gutter's `flexGrow` it runs to the last cell (see `MARGIN` above).

**Gray is structure and nothing else.** The rail, borders, connectors and caps. Anything that is
present but secondary — a disabled stepper arrow, a hint, a label — is `dimColor`.

Structure is `90`; secondary text is `2`. The box title is dim on purpose so it reads as a label
rather than as more border.

Boxes take a fixed width (`BOX_WIDTH`, 64, clamped to the terminal) so they share a rhythm down the
timeline; content wraps rather than widening the box.

**Nothing writes into the terminal's last cell.** Every clamp goes through `usable()` in
`output.tsx`, which is the terminal less a one-column `MARGIN`, and `contentColumns()` takes the
rail off that — so a block's right edge is in the same place whatever drew it. A block sized to
exactly the terminal puts its last character in the last cell and the wrap then arrives a
character before the layout expected it: the remainder lands on the line below, indented back
under the rail, where it reads as a new value rather than the rest of the one above. `command:get`
showed it worst, because machine output is full of lines within a character or two of the width.
The tables clamp through the same function; they fill the width on purpose and had the same
problem waiting.

**The one thing that widens a block is something that cannot be broken.** A URL longer than the
measure has to be cut to fit it, and half a URL cannot be copied out of a terminal — so `measureFor`
grows the block to the widest unbreakable token, and no further than the terminal. Below that width
it is cut either way, and cutting it inside a straight frame is the better of two bad answers. A
grown box keeps a column of air before its right border: a line running flush into the frame reads
as overflowing it, which is the opposite of what the growing is for.

`longestToken` in `src/ui/wrap.ts` measures a string; `calloutMeasure` in `Callout.tsx` measures a
callout's content, list markers and key columns included, because those are part of the line the
text has to fit on.

## Ink

- **`useInput` handlers never see later renders' values**, and a held key arrives as one chunk, so
  the handler fires repeatedly _synchronously_ and React batches it into one render. Closures and
  refs are both stale after the first press. Functional `setState` updaters only.
- **One callback can carry several keystrokes.** Fold each character through a reducer.
- **Enter can arrive without `key.return`** — a pty sends CR+LF and Ink reports `\n`, no flag.
- **`process.stdout.columns` can be `0`.** `|| 80`, never `?? 80`.
- **A frame taller than the terminal cannot be erased** — Ink appends and the view appears to
  repeat. Cause is almost always content with no width constraint (see `flexBasis={0}` in
  `TitledBox`).
- **`cleanup()`, not `unmount()`** — unmount leaves the instance registered and the next `render()`
  reuses a dead one: it draws, but stdin is gone.
- **Nested `<Text>` is inline, not a block.** Ink concatenates Text children into one string, so
  pre-wrapped lines handed to a `<Text>` parent come back joined — and joined without the spaces
  the breaks consumed. Lines are a `<Box flexDirection="column">` of `<Text>`, which is why
  `Prose` puts the color on each line rather than on a wrapper around them.
- `<Transform>` is Text-level, cannot wrap a `<Box>`. `minWidth` is border-box. A live view must
  carry its own leading blank line inside its tree so clearing removes it.
- **`<Transform>` is the only safe place to put a non-SGR escape.** It runs after layout, once per
  rendered line. Anything written into the text itself is measured as visible width — OSC 8
  hyperlinks are the case that bites (see `Callout`'s `Link`).

`renderToString` needs no terminal — static blocks never mount a reconciler, and tests are string
assertions.

## Testing

**`test/feature` runs commands end to end against a stub API.** `runCloud(args, routes)` in
`test/helpers/run-cloud.ts` points the real client at a `node:http` server with
`CLOUD_BASE_URL`, runs the command through oclif headless, and hands back the JSON it emitted
**and every request it sent**. Nothing is mocked, so a run exercises the bearer header, the JSON:API
content type, the unreadable-body guard, `redirect: 'manual'`, the error mapping, masking and
`--fields` — the code a mock would replace is the code most likely to break in a refactor.

The request half is the point. `audit:models` compares a model's keys against the DTO it was
ported from and has never seen a request body, which is where every expensive bug in this port has
been: `websocket-cluster:create` omitting a required `type`, `min_replicas` going out as `"3"`, a
managed queue sending a field the API prohibits. Assert on `run.to('POST /caches')[0].body`.

Things it took a while to get right, all of them now in the harness:

- **The stub serves `/api/...`**, because `apiBaseUrl()` adds it. The prefix is stripped once so a
  route is written the way the spec writes it.
- **Use the real id prefixes** from `src/core/id-prefixes.ts` in fixtures — `fls-`, `flsk-`,
  `scrt-`, `process-`, `wsa-`. A wrong one still passes, by falling through to the list path, so
  the test quietly stops covering the id path it was written for.
- **A relationship is absent unless the fixture includes it**, exactly as the API behaves.
- **`@oclif/test` re-splits the argv array on spaces**, so `--build-command=npm run build` arrives
  as three arguments. `runCloud` quotes for you.
- **Every run gets its own throwaway `HOME` and working directory.** Commands write into the tree
  they run in — `repo:config` dropped a `.cloud/config.json` into this repo the first time, which
  the next test's application resolver would have read. Pass `{ git: true }` when a command needs a
  repository and `{ tokens: [...] }` when it reads the stored config rather than the environment
  variable.
- **Run directories are not deleted until the process ends.** Vite's esbuild service inherits the
  directory it was spawned in; removing that directory killed it and the restart failed with
  `ENOENT` on a binary that was plainly there.
- **`succeeded(run)` instead of `expect(run.exitCode).toBe(0)`** — it puts the stderr JSON and the
  requests that did and did not match a route into the failure, where the bare assertion says
  "expected 1 to be 0".

`pnpm run audit` now also runs `audit:commands`, which fails if a command has no feature test at
all. Six are exempt with the reason written down: the three that open a browser, `auth`,
`completions` and `skills:install`.

- **Generate parity fixtures from PHP**, never hand-write them: `test/unit/generate-*-parity.php`
  invokes the real `BaseCommand::filterByFields` and `AgentDetector`. This caught two behaviors I
  had guessed wrong.
- `pnpm dev playground` renders every component in each of its states with no API behind it.
  That is the fastest way to get a human to look, and a human looking beats a pty capture.
- **Human output has no tests and that is deliberate for now.** The contract is pinned; the look is
  still moving.

## House style

**American spellings everywhere — copy, comments, identifiers, this file.** `color` not `colour`,
`organization` not `organisation`, `memoize` not `memoise`, `canceled` not `cancelled`. The product
and the API are American, so a mixed codebase means grepping for a word twice and guessing which
spelling a string uses.

The one exception is a value that is not ours: `DeploymentStatus` has `'cancelled'` on the wire, so
that literal stays as the API spells it, and a PHP method quoted in a comment keeps its own name
(`wasCancelled()`).

Enforced: no inline `if` (`curly`); blank lines around declarations, control flow and returns
(`tools/oxlint-plugin-house-style.js`, since oxlint lacks `padding-line-between-statements`).
Consecutive `const`/`let` may group.

Convention: single-expression helpers are arrows; anything with statements is a `function`
declaration, so hoisting lets helpers sit below their caller.

Comments explain **why**. A stale comment is worse than none — one here claimed `outro` closed the
timeline long after that moved to process exit.

## Keeping up with the spec

`pnpm run spec:drift` compares the vendored copy with the live one.
`.github/workflows/spec-drift.yml` wraps it, and is **manual only** — the schedule is written out
and commented. Run it from the Actions tab against a real change before letting it loose weekly.
The agent steps are inert until `ANTHROPIC_API_KEY` is set, so everything up to the pull request
works without one.

**Do not compare the files.** The API re-serialized the document at some point and produced a
32,000-line diff whose entire content was one sentence of prose reworded — a bot fed that would
open a pull request a week and be muted inside a month. Both sides are canonicalized (keys sorted,
formatting gone) and every remaining leaf is bucketed by whether it can change behavior;
`description`, `summary`, `title` and `example` are reported and otherwise ignored.

The useful half of that workflow is the step after the refresh: regenerate the types, then run
`verify`. A spec change that breaks a request body surfaces as a type error naming the command and
the field, which only works because no body is cast — see below.

**A changed operation and a new one are different things and get different pull requests.** A
change is a fix: the compiler names the command and the field, and `verify` passing proves it, so
that is an ordinary pull request. A new operation is a proposal — nobody has decided the CLI wants
it and there is no PHP command to port from — so those group by topic into one draft each, based
on the refresh branch. The question a reviewer answers is "do we want `cloud edge-network:*`", not
"here are nine unrelated commands".

What the drift check deliberately does **not** report is an endpoint that has been in the spec all
along with no command behind it. That is the port backlog — twenty-seven operations today,
`tinker` among them — and a bot that re-proposed it every
Monday would be muted by the second week.

## Recording what the API gets wrong

**`API-NOTES.md` is the running list**, and every gap goes in it: a spec that disagrees with the
API, a field the dashboard has and the public resource does not, behavior the CLI relies on that
nothing promises. Add the entry when you find it, with what it broke and what the CLI does instead
— the point is that the list can be handed to the API team rather than rediscovered one bug at a
time.

The entries that matter most are the ones marked **worked around**, because a workaround is a
hard-coded rule that can drift, and two of them already have: the preset sizes and the database
type names both went stale silently.

## Checking against Cloud itself

The Cloud application is at `~/Herd/cloud`, and it is the authority when the spec is ambiguous or
wrong. It answered in minutes what the spec could not:

- `app/Enums/DatabaseType.php` — the four current type names, and that each pairs with a version
  enum. `versions()` is **oldest first**, so the newest creatable one is `.at(-1)`.
- `app/Http/Controllers/Api/Public/DatabaseTypesController.php` — `/databases/types` returns the
  current types _and_ the retired ones, the latter with `versions: []`.
- `app/Http/Requests/Api/Public/StoreDatabaseRequest.php` — `version` is
  `['required', 'string', Rule::in($creatable)]`, and `prepareForValidation` rewrites a retired
  type to its current one and fills the version it implied.
- `app/ValueObjects/Database/Config/*Config.php` — the config schema each preset has to satisfy,
  with the bounds and enums.

Read it before guessing at API behavior. The spec is generated from it and is sometimes wrong;
this is not.

**But do not hard-code what the API already sends.** Almost everything above arrives at run time —
the type names, which versions are creatable, the config schema with its bounds and enums. Two
things did not, and both are now checked rather than trusted:

- **Version order.** `/databases/types` sends them oldest first, and nothing promises that: the
  spec types the field `list<string>` and there is no signal on the wire. Taking `.at(-1)` would
  make the default silently wrong the day it changed — you would just get Postgres 16. `byVersion`
  sorts the dotted numbers instead, so "newest" is true by construction.
- **The Dev/Prod/Scale presets**, which nothing serves. They skip the prompts, so `config_schema`
  is the only thing that would ever have checked them — `presetProblems` now does, and turns a 422
  into a sentence naming the field.

**`config_schema[].enum` is typed `list<string>` and carries numbers.** The compute units arrive as
`[0.25, 0.5, 1, 2, 4, 8, 10]`, so an uncoerced `includes(String(value))` never matches and every
Neon preset looked invalid. `toConfigField` maps them through `String` at the wire boundary, which
is where that belongs — `src/api/` is the wire, `src/core/` is what the rest of the code works
with.

**A test must call the mapping, not reimplement it.** The first version of this one had its own
copy of `toConfigField` that happened to coerce, so it passed while production compared a string
with a number. `toConfigField` is exported for that reason.

`test/unit/database-schemas.json` is **generated, never written by hand**:
`generate-database-schemas.php` dumps what `/databases/types` serves, straight from the config
classes. The first version of that test transcribed the bounds instead and passed while every
MySQL preset named a size the API had retired — `db-flex.m-1vcpu-512mb` where it now wants
`mysql-flex-512mb`. Those legacy names are converted server-side, but only for an organization
with the hibernation feature, so the presets worked for some accounts and failed for others. This
is the third time a hand-written fixture has agreed with the code and disagreed with reality.

## The spec

`openapi/cloud-api.json` is vendored; `openapi/normalize.mjs` fixes the upstream bugs and prints
each, so the output goes quiet when they are fixed upstream:

1. Database `config` discriminators map to schemas never emitted — hard bundle error.
2. Laravel `mergeWhen()` groups serialize as a property named `""`. Left alone,
   `environment_variables`, connection `username`/`password` and websocket `key`/`secret` vanish
   from the generated types.
3. `null` entries in `required`.
4. Three request schemas disagree with the API they describe. `StoreDatabaseRequest.version` is
   required with an enum of `[""]`, which nothing could satisfy — it keeps the `required` and
   loses the enum, because the API genuinely rejects a create without it.
   `CreateInstanceRequest` requires `visibility_timeout` and `shutdown_timeout`, which only a
   managed queue sets; and `polling_interval` is on the instance resource and in no request schema
   at all, though it is sent on create and update.

   **The `version` workaround used to drop the field from `required` instead, and that hid a real
   bug for months.** Nothing sent a version, the compiler had stopped asking, and every
   `database-cluster:create` failed with "The selected database version is invalid". A normalize
   entry that makes a field _optional_ removes the only thing that would have caught it — prefer
   correcting the schema to relaxing it.

Generation goes through `openapi/generate.mjs` rather than the `openapi-typescript` binary, for
one reason: the binary has no way to reach the `transform` hook, and without it `format: binary`
lands as `string` — so the avatar upload's body would type as text and the only way to send a file
would be a cast. One hook, and the compiler still checks the body.

Five routes are missing from the spec entirely — `/ip` behind `ip:addresses`,
`/cli/auth-sessions` with its `/exchange` sibling behind `auth`, and the two `code-executions`
routes behind `tinker`. `src/api/undocumented.ts` declares them by hand and merges them into
`paths`, so calling one still goes through the same client, headers and error handling as
everything else. Delete an entry when the spec catches up — **except the code-execution pair**,
which never will: its controller is `#[ExcludeAllRoutesFromDocs]`.

# Joe Notes

what parts of this are php specific and should be adjusted as we move into multilang
commands
tinker
