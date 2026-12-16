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

The command line for Laravel Cloud, built on oclif (commands) and Baton (interactive UI). Internals
are ours to shape. The public surface — `--json`, `--fields`, exit codes, the config file — is a
contract with its consumers.

This file is the rulebook. Each rule carries a short reason, because most of them were learned by
breaking them. If a rule looks wrong, say so and wait; don't quietly undo it.

## Contents

1. [Working here](#working-here) — commands, traps, harness snippets
2. [Layout](#layout) — where things live
3. [The contract](#the-contract) — what must not change
4. [Writing a command](#writing-a-command) — skeleton, resolvers, lists, writes, request bodies
5. [Output](#output) — the timeline, copy rules, components, color, timestamps
6. [Masking](#masking)
7. [Views](#views)
8. [Testing](#testing)
9. [The spec](#the-spec)
10. [Command notes](#command-notes) — rules that apply to one command
11. [House style](#house-style)

## Working here

```sh
pnpm dev <command>      # run from src
pnpm run verify         # build + bundle checks + run the built CLI + vp check + tests
pnpm run fix            # vp lint --fix && vp fmt — order matters
pnpm run audit          # the --json shape and every command's test coverage
pnpm run api:generate   # normalize spec, regenerate src/api/schema.ts
pnpm run mutate:area cache  # mutation-test one area; --list for areas
pnpm run mutate:survivors cache  # its survivors, a page at a time
```

- **`pnpm dev` and the tests load `src` directly**, never through oclif's mapping of
  `dist/index.js` back to source, which falls back to `dist` without a word whenever it can't
  register tsx (tsx 4.23.15 broke that). `bin/dev.ts` points every `package.json` target at its
  source; `runCloud` hands oclif the commands Vite imported and the init hook's source
  (`sourceConfig`). Neither needs a build or reads `oclif.manifest.json`. `check:dist` covers what
  ships: it runs `bin/run.js` against a stub and checks the manifest lists every command in `dist`.
- `fix` runs lint first: the blank-line fixer inserts newlines at column 0 and oxfmt re-indents.

### Traps

- **`node bin/run.js` runs `dist`**, so it tests the last build. Use `pnpm dev`. If a change "does
  nothing", check this first.
- **`oclif.manifest.json` outranks the `COMMANDS` map** for `node bin/run.js`. It is gitignored
  and written by `pnpm run build`; a new command is "not a cloud command" there until the next
  build. Never register a command conditionally — hide it instead.
- **A pty capture is not the screen.** It holds every frame ever written, erased ones included.
  It cannot tell you whether there is a blank line. Assert on `renderView` frames, or ask the
  user to look. Don't build a screen emulator; that was tried and was worse than useless.
- **Suspect the pty harness before the code.** `sleep` in an expect script does not drain the
  pty, so a large frame blocks the child mid-write and looks frozen. `expect` also sends faster
  than the app reads, so always `expect` a rendered string before sending keys. Give a strange TUI
  result one or two turns, then ask the user to run it.
- **Agent env vars are set in this session**, so any capture prints JSON unless the script unsets
  `CLAUDECODE` and friends. That is `wantsJson` working.
- **Never follow API redirects.** The API answers some requests with a 302 to the web app (a
  repository the organization cannot reach, for one). The client sets `redirect: 'manual'` and
  reports the destination. Never undo that.
- **Look up identifiers, labels and URLs; never guess them.** Id prefixes are in
  `src/core/id-prefixes.ts`, status labels beside their model, dashboard URLs in each model's `url`
  helper. Guessing has been wrong every time (`dep-` for `depl-`, an id route for the app URL).
- **The config directory is `$HOME/.config/cloud`, never `$XDG_CONFIG_HOME`.** It reads `HOME`,
  then `USERPROFILE`, then the passwd entry. Honoring XDG would silently move the token file. To
  isolate a run, set `HOME`.
- **Verify, don't infer.** A near-empty `oxfmt --init` file does not mean oxfmt has no options; a
  silent lint rule may just need options. Read the source or docs before asserting.
- **A terminal is the truth for what a terminal shows.** Trailing spaces and wrap points can't be
  read off source.

### Harness snippets

**A stub API must serve `/api/...`.** `apiBaseUrl()` is `${baseUrl()}/api`. A stub matching
`/caches` falls through to its catch-all and every model comes back empty — blank names, null ids,
crashes that look like real bugs.

Token, without printing it:

```sh
TOKEN=$(node -e 'const c=require(require("os").homedir()+"/.config/cloud/config.json");process.stdout.write(c.api_tokens[0])')
```

Drive the TUI. It needs a pty on stdin _and_ stdout and the agent vars gone:

```tcl
foreach v {AI_AGENT CLAUDECODE CLAUDE_CODE CLAUDE_CODE_IS_COWORK CI GITHUB_ACTIONS} {
  if {[info exists env($v)]} { unset env($v) }
}
set env(LARAVEL_CLOUD_TOKEN) $token
spawn -noecho npx tsx bin/dev.ts application:list
stty columns 120 < $spawn_out(slave,name)
expect "Viewing"
sleep 1
for {set i 0} {$i < 12} {incr i} { send -- "\033\[B"; sleep 0.15 }
send -- "\r"
expect eof
```

`env COLUMNS=` does not reach `process.stdout.columns` when stdout is piped. Resize the pty.

## Layout

| directory   | holds                                                   |
| ----------- | ------------------------------------------------------- |
| `api/`      | the wire: generated `schema.ts`, client, errors, paging |
| `models/`   | the shapes we print, mapped from the wire               |
| `ui/`       | Cloud's own views, on top of Baton                      |
| `commands/` | the surface                                             |
| `core/`     | the machinery the rest stand on                         |

- Add a directory when there are files to put in it, never for a layer.
- A command with no topic (`usage`, `deploy`, `ship`) is a file directly under `src/commands/`.
  `src/index.ts` is generated from both shapes.
- **Generated types stay behind `src/api/`.** `schema.ts` is the wire format; `src/models/` maps it
  to what we print.
- **The framework is `@laravel/baton`**, a separate package in `../baton`, published to npm. Its
  entries: `@laravel/baton` (the surface) and `/components` (pieces for views) load the timeline; `/core`
  (`wantsJson`, `--fields`, masking, exit codes, JSON writers, errors, `form`, `listing`),
  `/oclif` (`BaseCommand`, list flags), `/headless`, `/callout`, `/highlight` and `/utils` never
  do, so JSON paths may import them statically. `src/ui/` keeps only what is Cloud's: the views in
  `src/ui/views/` (deploy monitor, logs, watchtower), and `help.ts`, which is Baton's `BaseHelp` retitled
  "Laravel Cloud CLI". Baton supplies help's colors, so `package.json` has no `oclif.theme`; adding
  one overrides Baton's key by key.
- **Baton is a dev dependency, inlined into `dist`** (`deps.alwaysBundle` in `vite.config.ts`).
  Homebrew installs with npm's `--min-release-age`, so a Baton published alongside a release can't
  be resolved for a day. Its own dependencies stay external, so each must also be in Cloud's
  `dependencies`; check Baton's `package.json` when bumping it.
- **Ink is still installed, and is not ours.** `@oclif/plugin-commands` draws `cloud commands` with
  `@oclif/table`, which brings Ink 5 and React 18. Nothing in `src` may import either.
- **`CloudCommand` is Baton's `BaseCommand`** (`@laravel/baton/oclif`, the one Baton entry that imports
  oclif) plus `connect`/`begin`/`client`, the config store, the cleartext-token warning, and
  Cloud's own surface from `ui()`. Emitting, masking, `browse`, `destroy`, `fieldsToChange`,
  `runSubcommand` and `catch` are Baton's; so are `listFlags` and the `--limit` wording.
- **`codeBlock` holds output with no language, `output` or `result`; any other language is code.**
  Baton colors only languages a CLI registers, and Cloud registers PHP in `src/ui/output.ts`. The
  `shell` blocks in `completions` are code but stay uncolored.
- **Rebuild Baton after changing it** (`pnpm run dev` there watches). Cloud reads its `dist`.
- **Errors are Baton's `CliError`.** `CloudError` subclasses it to narrow `code` to Cloud's codes,
  and Baton's `BaseCommand.catch` matches the base class, since Baton's `form` and `listing` throw
  their own. `CloudApiError` sets `rejected` on a 422, which is what `form` asks again about.
- **Only Baton's screen writes human output to stdout.** Cloud's views go through `ui.show` and
  `ui.block`, so they take turns with Baton's prompts and spinners.
- **JSON runs never load the timeline.** `CloudCommand.init()` imports `src/ui/output.ts` only when
  someone is watching, and `ui()` returns `headlessUi`, a no-op surface, otherwise, so commands call
  `ui.intro(...)` unconditionally. `Ui` is derived from `src/ui/output.ts`'s exports (Baton's surface
  plus Cloud's views), never restated. `pnpm run check:lazy-ui` fails the build when anything
  statically reachable from `dist/index.js` — every chunk, not just the entry — holds Baton's
  `index.js` or `components.js`, found by the module comments Rolldown writes. Loading them costs
  about 35ms.

## The contract

The contract is what a machine reads: the `--json` shape, `--fields` paths (unknown ones are
ignored, not an error), exit codes, and `~/.config/cloud/config.json`. A non-default
`CLOUD_BASE_URL` gets its own file keyed by host, which keeps staging tokens off production.

- **`wantsJson` = `--json` or non-interactive.** Every command works headlessly.
- **Human output is ours to improve; machine output is a promise.**
- **`audit:models` is a ratchet.** It fails when a model stops publishing a field recorded in
  `contract/json-fields.json`, and says nothing when one grows. Its other half is strict both ways:
  a model's `fields` must match its own type, since `fields` drives `--fields` and the type drives
  the payload.
- **`audit:commands` fails a command with no feature test.**
- **The design is a product decision.** Which questions get asked, in what order, with which
  component, what each defaults to, what is announced and when — changing that means saying so and
  waiting.

### Quirks kept on purpose — these look like bugs

- `Environment.branchId` is always null.
- `application:list` carries less than `application:get`, so `defaultEnvironmentId` is null there.
- Agent detection is presence-based: `CLAUDECODE=""` and `CURSOR_AGENT=0` both count.
- A request body strips only null, so no field can be cleared by sending null.
- `skills:install --json` exits 0 even when every skill was skipped; the payload names them.
- `environment:logs` with an empty window exits 0 on a JSON run; only a person sees the non-zero code.
- `deploy -n` with no application emits `{"status":"redirect","command":"ship"}` and exits
  non-zero.

### Open question: what `command:*` publishes

`command:get`, `:list` and `:run` publish one shape and `tinker` another, for what the API treats
as one resource. `contract/json-fields.json` records the wider one (`command`, `updatedAt`,
`environment`, `instance`, `initiator`); `src/models/command.ts` emits the narrower one (`code`,
`failureReason`). Choosing changes what an existing consumer receives, so it is a `--json`
decision. `audit-models.mjs` reports it as unsettled. Don't resolve it by editing one side.

## Writing a command

### Skeleton

```ts
const { args, flags } = await this.parse(CacheGet)
const { ui, context } = await this.begin('Cache Details', flags)
```

`begin` is `open` (records `parsedFlags`, draws the title) then `connect` (builds the client and the
`ResolverContext`). It exists to hold two rules:

- **The title comes before the client.** Resolving a token can open a spinner and an organization
  picker; that question needs a heading above it.
- **`parsedFlags` can't be forgotten.** `--fields`, `--show-sensitive` and `--force` reach the JSON
  emitter and the masker through it.

Exceptions: `auth`, `auth:token`, `completions`, `docs`, `docs:read`, `repo:config` and `skills:install` only `open`. `instance:create` validates `--type` before connecting;
`repo:config` needs the Git root first and passes `ignoreLocalConfig`.

- **`parse` stays at the call site.** It needs the concrete class to type its flags; a generic one
  in the base turns `flags.timeout` into `unknown`, which is the check that caught `min_replicas`
  going out as `"3"`.
- **Examples go through Baton's `cli()`** (`@laravel/baton/oclif`):
  `cli('cache:get', 'cache:get my-cache --json')`. Only examples that pipe _into_ the CLI spell
  `<%= config.bin %>` inline.
- **Anything that costs a request says so:** `spin('Fetching applications...')`.
- **Nothing slow sits between two mounted views.** It shows as a dead pause with no spinner. Put
  the work under a `spin` — including things nobody thinks of as a request, such as a dynamic
  import plus `git rev-parse`, or a re-fetch after a pick.

### Resolving resources

A resolver turns an argument (id or name), local config, or a pick into a resource.

- **Wording comes from the label, and the label is what the command calls the thing.**
  `Bucket key` is fetched as `bucket keys` and missing as `No bucket keys found.`. `Resolvable`
  takes a `words` object only for what a lowercase label can't give (`WebSocket cluster`,
  `background processes`, `Database` for a cluster). Plurals default to label + `s`, so check the
  plural when adding a resource.
- **An empty list is not a failed lookup.** Nothing to pick from throws `No snapshots found.`,
  not "provide a valid ID".
- **An empty _filter_ is not an empty list.** `fromRepository` returns null when the git remote
  matches nothing, so the cascade moves on to the full list.
- **Fetch by id through `nullIfNotFound`** (`src/api/errors.ts`). Null only for a 404; anything
  else is the caller's. A blanket `catch` reports an expired token as "not found".

  ```ts
  const fetchCache = (context: ResolverContext, id: string): Promise<Cache | null> =>
    nullIfNotFound(async () => {
      const { data } = await context.client.GET('/caches/{cache}', {
        params: { path: { cache: id } },
      })

      return data === undefined ? null : CacheModel.fromResource(data.data)
    })
  ```

- **`findApplication`** finds a name by listing, and falls back only on a 404.
- **A nested resource resolves its parent through `scope`**, never inside a fetcher. `resolve.ts`
  runs `scope` just before each spinner; inside `fetchOne` it would open a picker under a live
  spinner, which the UI cannot do. Memoize the scope (`src/core/memoize.ts`) and keep it lazy.
- **`value()` is how a resolved value is shown** — label in the top border, identifier in the
  bottom. A picked table row collapses into the same box.
- **`announce: false` silences both the announcement and the picker's collapse.** Pass it when the
  command's `details` is about to say the same thing. A _parent_ still announces:
  `bucket-key:get` names the bucket, because the key's details don't.
- **Re-fetch after resolving from a list when the list is a summary.** `bucket-key:get`,
  `database-snapshot:get` and `websocket-application:get` do, because the list lacks secrets,
  snapshot status and websocket keys.
- **A model field from a relationship needs that relationship in `include`** on every fetch that
  feeds it, list and detail. Without it the API sends no `relationships` key and the id stays null
  forever. Single objects always; unbounded collections (`deployments`, `secrets` on an
  environment) only where needed. Check the spec: `/caches/{cache}` has no `include`, and
  `/environments/{environment}` doesn't offer `domains`.

### The organization

- **Chosen once per process** (`chosen` in `src/core/token.ts`). A `*:list` that opens a `*:get`
  must not re-run the picker. `--organization` and `ignoreLocalConfig` always get a fresh answer.
- **Announced whenever it was chosen, and only then** — by the picker, or from `repo:config`'s
  default. With one token nothing was decided. `announceOrganization` skips when already announced.

### Lists

A `*:list` is `browse`:

```ts
await this.browse(ui, (page) => fetchCaches(context, page), {
  label: 'Cache',
  fetching: 'Fetching caches...',
  empty: 'No caches found.',
  id: (cache) => cache.id,
  columns: CACHE_COLUMNS,
  opens: 'cache:get',
})
```

- **One column definition per resource**, beside its resolver (`CACHE_COLUMNS`), read by both the
  list and the picker in `resolve.ts`, so they can't drift. Its `row` returns every cell, the id
  first, so `headers` and cells line up; a pick collapses into the second cell, the name.
- **`announce` follows `opens`.** A table that opens a detail view doesn't collapse into a box;
  one with nowhere to go (`secret:list`, `environment-secret:list`, `dedicated-cluster:list`) does.
- `scope` carries the ids a nested detail command needs first (`database:get` takes the cluster).
  `describe` is the escape hatch; only `deployment:list` uses it.
- **`dataTable` takes items and `Columns`, and returns the chosen item** — a server search result
  included — so no caller maps a row back to what it drew.
- `managed-queue:failed-jobs` is hand-written: it is the only table with row actions (`r` retry,
  `d` delete). With `actions`, `dataTable()` returns `{ item, action }`.
- `deployment` has its own picker in `resolve-deployment.ts`.

### Pagination

Every list endpoint pages at 100. `normalize.mjs` adds `page` and `per_page` to every paginated
operation; `per_page=100` goes out on every request even though the API ignores it today.

- **A fetcher returns one `Page`, never an array** (`src/api/pages.ts` reads Laravel's paginator
  into Baton's `Page`; Baton's `listing` walks). The caller decides how far to go.
- **Printing stops at `--limit`** (default 1000, `0` for all). A JSON run that stopped short warns
  with `writeWarningJson` and still emits a bare array; a person is told before the table. Use
  `listing`, `respondWithList` and `explainLimit` on `CloudCommand`.
- **A lookup walks as far as it must, and fails at `CEILING`** (5,000) with `too_many_results`.
  Giving up quietly would read as "not found". An explicit `--limit` has no ceiling.
- **Where the endpoint filters, don't walk.** `filtersByName` on a `Resolvable` says the fetcher
  honors `filter[name]` (or `filter[key]`, `filter[command]`). Filters are partial matches, so pick
  the exact one afterwards. Applications try name, then slug.
- **`allOf` is for code that needs the whole set.** It refuses at the ceiling, since a partial set
  would pass as the whole.
- **First page on purpose** only with the reason at the call site: `defaultRegion`,
  `command:run --history`, the deployment picker, the failed-job pickers.
- **The table loads as you scroll.** `DataTable` takes a `feed` (`more`, `total`, `done`, optional
  `search`) and asks for the next page within a screen of the end. Column widths come from the
  first page; later wider cells truncate.
- **Search asks the server when it can.** Shown rows are the loaded matches plus server results,
  filtered the same way. Without `search`, entering search loads up to the limit and filters.
- **A row is found by id, never index** — a search result may be a row the table never loaded.

### Detail views

- **A detail view (`details`) leads with the human handle, then the id** — the same order as `value`
  and every table's `describe`. With no name, lead with what the table collapses to (the command, or
  a deployment's status).
- **Show what another command points at.** If a hint says "check X with `environment:get`", X must
  be there.
- **A masked field is masked so it can be shown.** Run the record through `maskSensitiveKeys`, then
  `recordLines` in `format.ts`.
- **Type-specific rows are filtered**, as `instance:get` shows queue state only for a managed queue.
- **The dashboard URL is `{baseUrl}/{org.slug}/{app.slug}/{environment.name}`**, never an id route.
  Writes re-fetch so the organization and environment are there to build it.

### Writes: forms

Baton's `createForm` holds a command's inputs. The body goes inside `form.submit(...)` and re-runs on
a 422: resolved fields return instantly, and only fields the API named are asked again, seeded with
the rejected value.

```ts
const name = await form.field('name', {
  prompt: (current) =>
    ui.text({ label: 'Name', defaultValue: current ?? fallback, required: true }),
  fallback: () => fallback, // headless only; may be async
})
form.declare('root_directory') // never asked for, but a 422 can still name it
```

- **`field()` returns the value**, typed from the prompt. Don't read it back by string key.
- **Keys are the API's field names** (`root_directory`), so errors map with no translation. A
  scoped field also matches its unscoped name.
- Headless with errors: structured stderr JSON with the offending values, exit 5. The same failure
  twice with nothing promptable (a plan restriction) stops rather than replays.
- **Mark a secret field `sensitive`** so a headless failure reports `*****` instead of the value.
- **`flagIsDefault`** makes a flag seed the prompt instead of answering it (first pass only).
- **`form.value(key)`** reads back a field for a payload built from optional fields. Otherwise use
  `field()`'s return.
- **A source provider the remote can't answer is asked for**, never defaulted to GitHub.

### Writes: updates

- **An update is a list of field descriptors.** Flags pick what changes; with no flags a
  multiselect asks. The list drives prompts, the change report and the body. See
  `application/update.ts`.
- The multiselect has no `required`; picking nothing is an error afterwards, with its own wording.
- **Report changes for what the flags carried, before sending**, not for what is about to be
  prompted.
- **A flag-driven update confirms first** unless `--force`. `fieldsToChange` returns `fromFlags`
  for `confirmUpdate`, which takes the resource name spelled out (`database cluster`).
- **A single-field update just prompts** (`bucket-key:update`).
- **Send what you asked for.** A prompt whose answer never reaches the body reports a change that
  didn't happen.
- **A boolean previous value reads `true`/`false`**, never `1` or blank.
- **Each descriptor gets a `write`.** `body[field.key] = value` can't be typed, and the descriptor
  is where a flag string becomes the number the API wants.
- The field `label` is a noun for the multiselect and change report (`Auto upgrade enabled`); the
  prompt is a question (`Enable auto upgrade?`).

### Writes: settings the API splits or ignores

- **A flag names a setting, not an API field.** Scale to zero is `hibernation_timeout` on an app
  cluster and `sleep_with_app` on a worker; `instance:update` has one `--scale-to-zero` taking
  minutes or true/false by instance type.
- **Refuse locally only where the API would say nothing.** The API silently ignores hibernation,
  Octane and Inertia on non-app instances and `sleep_with_app` on non-services, so
  `instance:update` refuses those. `cache:update` does not: the API answers with a 422.
- **A mirrored capability decides what is offered, never what is refused.** Our hard-coded lists
  have been wrong (eviction policy was not Valkey-only). A flag for a setting the type is believed
  to lack goes through `form.declare`, so a 422 is reported once rather than reopening a prompt.
- **What the environment runs decides what is offered, not what is sent.** `runsPhp` and
  `runsLaravel` (`src/models/environment.ts`) read the API's `language` and `framework`, and a
  missing one counts as a match. They keep the PHP version, Octane, Inertia SSR and the scheduler
  out of prompts, multiselects and detail views on other stacks; a flag naming one is still sent.
  `tinker` is the exception: its code is PHP, so it refuses outright.
- **Where the API groups a list, keep the group.** `/instances/sizes` sends `general` and
  `managed_queue`; ask for the group by name. Never flatten and guess it back from a string prefix.

### Request bodies

**Never cast a request body** (`body: { … } as never`). It switches off the only check against the
spec — that is how `websocket-cluster:create` came to omit a required `type`. Use
`src/api/requests.ts`:

- **`RequestBody<path, method>`** — declare it on any object a command assembles.
  `Record<string, unknown>` passes any all-optional shape, so it checks nothing.
- **`oneOf(allowed, value)`** — narrows a string into a closed enum, `undefined` if not allowed.
- **`asInstanceSize`, `asClusterConfig`** — the only two unguarded casts, each on one field with
  the reason at the definition.
- **Where an endpoint serves the list, check against it and assert after.** `requireSize` in
  `src/core/cache-types.ts` is the shape to copy: match against what `/caches/types` sent, refuse
  by name with what is offered, then assert the enum. The static enum holds every size ever, so it
  passes retired ones.

### Trusting what the API sends

- **Don't hard-code what the API sends at run time** — type names, creatable versions, config
  schemas with bounds and enums.
- **Sort versions** with `byVersion`; nothing promises `/databases/types` sends them in order.
- **Presets come from `/databases/presets`**, per type and region. A plan or region can leave
  `dev` out, so `pickPreset` falls back to the first offered unless one was named.
- **WebSocket tiers come from `/websocket-servers/types`**, with `available` per plan. The spec
  types `max_connections` as any integer, so `requireMaxConnections` is the only check.
- **`config_schema[].enum` carries numbers** despite being typed `list<string>`. `toConfigField`
  coerces with `String` at the wire boundary.

### Ending a command

- **`this.exit()` throws oclif's `ExitError`.** `CloudCommand.catch` recognizes it and draws
  nothing more. Narrow on the class, never the exit code: every `CLIError` carries `oclif.exit`.
- **Run nested commands with `runSubcommand`**, never `this.config.runCommand`. It catches
  `ExitError`: zero returns, non-zero stops the caller with the same code. Every `*:list` →
  `*:get` hand-off uses it.
- **`respond` is a JSON run's answer, and does nothing for a person.** It takes an exit code for a
  command that finished while what it _ran_ failed. To fail, throw a `CloudError`.
- **Emitting JSON ends the process**, so anything a JSON run needs must happen before the emit.

## Output

### The timeline

Everything is one timeline: a gray rail down the left, blocks hanging off it, one blank rail line
between blocks.

- The rail opens `╭` on the first block and closes `╰` once at process exit — **not** per command,
  so a command that runs another reads as one. `openTimeline` and the exit handler write both, so a
  JSON run pays nothing.
- A blank line sits outside each cap; no rail line sits between a cap and a block.
- **There is no `outro`.** A command's last word is `success`.
- `watchtower` is the one view off the timeline. It takes the alternate screen, so its boxes are
  `closed` (own left edge and padding). Everything on the timeline is `gutter` + `titledBox`.

### Copy

**Intros are the command spelled out, Title Case.**

| kind                                       | shape              | examples                                                |
| ------------------------------------------ | ------------------ | ------------------------------------------------------- |
| create, update, delete, any action         | `Verb Resource`    | `Create Cache`, `Pause Managed Queue`, `Attach Secrets` |
| `*:get`                                    | `Resource Details` | `Cache Details`                                         |
| `*:list`, and any table that is not a list | plural noun        | `Caches`, `Instance Sizes`, `Failed Jobs`               |

Imperative, not gerund: the spinner below already says `Creating cache...`. `Tinker` and `Usage`
are nouns because the command is one. "Laravel Cloud" appears only in `Deploy Application to
Laravel Cloud` and `Ship Application to Laravel Cloud`, where it names the destination.

**A boolean prompt is a verb phrase with a question mark:** `Enable auto upgrade?`,
`Store data in the EU?`. Not a bare noun (`Public?`) and not a wrapper (`Do you want to…`).

**Punctuation follows what the line does.** A sentence ends in a full stop — every `success`,
`warning`, `error` and `info`. A line handing over something to read or type ends in a colon then
the thing (`Could not push: <stderr>`), or a spinner's `...`. Errors say "Could not …", never
"Failed to …".

**A command's last word is ``Noun `name` verbed.``** — ``Cache `sessions` created.``,
``Domain `example.com` deleted.``

- The handle is whatever the resource's `details` leads with: `name`, a secret's `key`, a
  background process's `command`. A deployment (and `command:run --no-monitor`) uses the id.
- A delete names what it removed.
- No `successfully`; the green `✔` says it.
- A message that is also a `--json` payload is split: backticks and the stop belong to the human
  line only. `destroy()` already has separate `json` and `done`. An error needs nothing: Baton
  writes a `CliError`'s `machineMessage`, which drops the backticks, so write the human line.
- Exceptions: commands whose last word is a bare URL (`application:create`, `application:update`,
  `dashboard`, `browser`), and `ship`'s `Shipped!`.

**Confirmations name the resource the way the success line does:**

```
◆  Delete cache `sessions`?
✔  Cache `sessions` deleted.
```

**Backticks mark anything someone might type back** — in prose, callouts, notes, box titles,
spinner and task labels. `codeSpans` in Baton's `src/render/spans.ts` is the one implementation. It
styles the text _around_ a span rather than wrapping it, so a cyan name stays full strength inside
a dim title.

**When copy moves, check `src/core/remote-repo.ts`.** It is only reached from `dashboard`,
`browser` and `ship` in a directory with no remote, so it misses every pass.

**Name Cloud in copy with `cloud()`** (`src/core/laravel-cli.ts`), as in
`` `Run \`${cloud()} deploy\`` ``, never a literal `cloud` and never `this.config.bin`: it says
`laravel cloud` when the Laravel CLI runs Cloud and `cloud` otherwise, while a running command's
`this.config.bin` is always `cloud`. Help text uses it too, though the build bakes it into the
manifest as `cloud`; see [Run as `laravel cloud`](#run-as-laravel-cloud). A name the grep can't
see, such as `` `cloud ${listCommand}` ``, is still a literal.

### The UI surface

| kind            | shape                        | examples                                                                               |
| --------------- | ---------------------------- | -------------------------------------------------------------------------------------- |
| writes a block  | positional                   | `intro(message)`, `answered(label, value, info?)`, `callout(label, content, options?)` |
| asks a question | one options object           | `text({…})`, `select({…})`, `dataTable({…})`                                           |
| wraps work      | subject first, callback last | `spin(label, work)`, `task(options, work)`                                             |

- No `with*` or `run*` prefixes. `dataTable` is interactive; `details` is static.
- **`titledBox` is the template for every boxed block.** Never hand-roll borders. Its header
  documents how to use it.
- **`info`, `success`, `warning` and `error` are one line; `callout` is a titled box for a message
  with steps**, and takes the same four as its `type`. Callout content is a string or parts from `@laravel/baton/callout`,
  which holds no timeline, so commands import it statically:

  ```ts
  ui.callout(
    'Your application is ready',
    [
      'Nothing is deployed yet. Push a commit to `main`.',
      heading('Deploy it'),
      steps(['Run `cloud deploy`.', 'Watch it with `cloud deploy:monitor`.']),
      pairs({ Region: 'us-east-2', Environment: 'production' }),
      link('https://cloud.laravel.com/docs/deploying', 'Deployment docs'),
    ],
    { type: 'warning', info: 'app-a2249faa' },
  )
  ```

- **A monitor is `ui.task`**, not a hand-rolled frame: spinner, label, elapsed clock, and a no-op
  logger when headless, so one loop serves both paths. `deploy` and `command:run` use it.
- **`searchable` is a request.** `select` and `multiselect` turn search on only from ten options.
- **A textarea opens with the cursor at the start; a text input at the end.** The textarea's
  viewport opens at the top, so a cursor at the end would sit off-screen.
- **The table is a scrolling viewport**, not pages.
- Shared helpers in `@laravel/baton/utils`: the key helpers (one stdin callback can be several
  keys), scrolling, `truncate`.

### Width and wrapping

- **Boxes take `BOX_WIDTH`** (64, clamped to the terminal); content wraps rather than widening.
  Notes wrap to the same measure.
- **Nothing writes into the terminal's last cell.** Every clamp goes through `usable()` in
  Baton's `screen.ts` (terminal less a one-column `MARGIN`); `contentColumns()` takes the rail off that.
- **Wrap prose with `wrapProse`** (Baton's `src/wrap.ts`), which breaks on tokens. A backtick span and
  anything that looks like a URL are one token however long, so they stay copyable. A token wider
  than the measure gets its own line. Punctuation right after a token stays attached.
- **`wrapLines` is different**: character-exact slices so a textarea cursor maps to a row and
  column. Don't confuse the two.
- **Only something unbreakable widens a block.** `measureFor` grows it to the widest unbreakable
  token, up to the terminal, keeping a column of air before the right border. `longestToken`
  measures a string; `calloutMeasure` measures a callout including markers and key columns.
- **`callout` knows its measure** through `contentWidth` beside `titledBox`.

### Color and glyphs

| role                                | color                              |
| ----------------------------------- | ---------------------------------- |
| rail, box borders, connectors, caps | `RAIL_COLOR` (gray / `90`)         |
| labels, box titles, trailing ids    | dim (`2`)                          |
| values                              | green                              |
| intro and active/search state       | cyan                               |
| status glyphs                       | per `glyph` in Baton's `glyphs.ts` |

| glyph | means                              | color  |
| ----- | ---------------------------------- | ------ |
| `•`   | a note, nothing is being asked     | cyan   |
| `◆`   | a prompt waiting on an answer      | cyan   |
| `▲`   | a validation error, or `warning()` | yellow |
| `✔`   | answered, or `success()`           | green  |
| `✘`   | canceled, or `error()`             | red    |
| `•`   | a step that never ran              | dim    |

- Glyph shape carries prompt state; color carries severity.
- **Gray is structure only.** Anything present but secondary (a hint, a disabled arrow) is dim.
- **`info` has no text color**; it carries instructions in the reader's own foreground.
- **An absent value is a dim `—`**, never green.
- **A link is cyan and underlined.** Where the terminal can't take a link, the label keeps the
  underline and the URL follows dim.

### Timestamps

- **Shown to a person as `2026-09-16 08:49:12 UTC`**, via `dateTime` in `src/core/format.ts`.
  `--json` keeps ISO 8601.
- **Always UTC.** Cloud runs in UTC, so every `ui.dateTime` passes `utc: true` (Baton's prompt is
  local time otherwise); converting only what is read would restore a database to the wrong hour.
- **Detail views add relative time**, trailing dim: `timestamp()` gives
  `2026-09-16 08:49:12 UTC 3 hours ago`. Tables and picker labels stay on `dateTime()`.
- **`relativeTime`** (Baton's `src/time.ts`) is the one wording; `core/format.ts` re-exports it and
  Baton's `moment.ts` delegates to it.
- **The `dateTime` prompt is a bounded moment edited a field at a time**, not a calendar. Its rules
  live in Baton's `src/moment.ts`; read it before changing the component.
- **Turn a moment into a `Date` only through `toDate`**, which takes the zone. The `Date`
  constructor always reads local time. Catch this class of bug with `TZ=Asia/Tokyo vp test`.

## Masking

Masked, and lifted by `--show-sensitive`:

- `ApiToken.token`, with a four-character suffix so tokens stay tellable apart
- `BucketKey.secretAccessKey`
- `DatabaseUser.password`, which only the create sends
- `Cache.connection` and `DatabaseCluster.connection`, by key, recursively, through
  `maskConnection` (`src/core/sensitive.ts`), which adds `url` and `uri` to Baton's secret names
- `Environment.environmentVariables`
- `WebsocketApplication.secret`
- `ModelGatewayKey.key`, which only the create sends
- `WebhookEndpoint.secret`, which only the create and `webhook-endpoint:rotate-secret` send

**`WebsocketApplication.key` is not masked, and must not be.** It is the public client key for
front-end config; masking it breaks `websocket-application:get --json | jq .key`.

A form field marked `sensitive` is reported as `*****` in the headless error payload, which lands
in CI logs. `secret:create`, `secret:update` and `environment:variables` mark their values.
`test/unit/masking.test.ts` covers all of this.

**A model that nests a masked model calls that model's `mask`.** A model with no `mask` prints
what it nests in the clear, which is how `instance:get` printed its environment's variables.
`test/unit/nested-masks.test.ts` fails a model that builds a masked model and never masks it.

## Views

A view is Baton's `View`: a state, a `render(state, columns)` returning `Lines`, a `keypress` and a
`start` for timers and fetching. `ui.show` draws it at the bottom of the timeline until it ends.
Baton's `docs/AGENTS.md` is the reference.

- **Build every visible string with `paint`** (or `dim`, `cyan`), which strips terminal control
  sequences from API strings. A string already painted — a glyph — goes through `raw()` if it has
  to pass through `paint` again, or the escapes are stripped.
- **Cut a styled line with `line()`** in `src/ui/views/line.ts`, never `truncate` after painting,
  which splits an escape sequence. `spread` puts two pieces at either end of a line.
- **Ctrl-C never reaches `keypress`**; it rejects `ui.show` with `Interrupted`. Cloud's watches
  treat it as `q` (`watch` in `src/ui/output.ts`).
- **One read can carry several keystrokes**; Baton splits them, so `keypress` sees one key at a time.
- **`process.stdout.columns` can be `0`.** Use `|| 80`, never `?? 80`.
- **A frame taller than the terminal can't be erased**; Baton draws only its bottom rows. Size a
  full-screen view to `rows - 1` yourself, as the watchtower does, rather than lose its top.
- **`ui.block` during a view writes above its frame**, once, and survives the view. Use it for
  anything that must stay on screen (finished deployments, log lines).
- Views need no terminal: Baton's `renderView` (`@laravel/baton/testing`) drives one and returns its
  frames as strings.

## Testing

**`test/feature` runs commands end to end against a stub API.** `runCloud(args, routes)` in
`test/helpers/run-cloud.ts` points the real client at a `node:http` server, runs the command
through oclif headless, and returns the JSON it emitted **and every request it sent**. Nothing is
mocked. Assert on request bodies — `run.to('POST /caches')[0].body` — since that is where the
costly bugs have been.

- Routes are written as the spec writes them; the harness strips `/api`. A literal route beats a
  parameterized one, as in the API: `/websocket-servers/types` is not a cluster called `types`.
- **Use real id prefixes** from `src/core/id-prefixes.ts`. A wrong one still passes by falling
  through to the list path, so the test stops covering the id path.
- **A relationship is absent unless the fixture includes it**, as with the real API.
- `runCloud` quotes args for you; `@oclif/test` re-splits the argv array on spaces.
- Each run gets its own throwaway `HOME` and working directory. Pass `{ git: true }` for a repo and
  `{ tokens: [...] }` to read stored config instead of the env var.
- Run directories are deleted only at process exit; removing one kills Vite's esbuild service.
- **Use `succeeded(run)`**, not `expect(run.exitCode).toBe(0)`; it prints stderr and the unmatched
  requests.
- **A write's test asserts `run.payload` as well as the request body.** Emitting the result is
  half of what a write does, and a dropped `respond` passes every body assertion; the first
  mutation audit found that in 41 commands.
- **Every refusal before a request has a test**: the exit code, and `run.to(route)` empty. Skipping
  an untested refusal sends the request anyway, or an emptied body.
- **`runCloud` fails any request with an unfilled path parameter.** openapi-fetch leaves a missing
  one in the URL as `{name}`, which every route pattern matches, so `params: {}` passed tests.
- `audit:commands` exempts six commands, with reasons: the three that open a browser, `auth`,
  `completions` and `skills:install`.
- **Human output has no tests, deliberately.** The contract is pinned; the look still moves.
- **Mutation testing runs weekly, not in `verify`.** A scheduled agent runs `mutate:area`, fixes
  tests that pass whatever the code does, and proposes rules in a draft PR; incremental reports
  live on the orphan branch `mutation-reports`. `tools/stryker-ignore-output.mjs` skips human
  output, for the same reason as above. Stryker prints no survivors; `mutate:survivors` pages
  through the area's report, one line each, so a run never dumps thousands into the agent.

**Fixtures must come from reality.** Hand-written fixtures have agreed with the code and not the
API four times.

- `test/unit/database-schemas.json` is a recording of `/databases/types`. Never hand-edit it.
- **A test calls the real mapping**, never a copy of it (`toConfigField` is exported for this).
- **A list fixture leaves out what the real list leaves out.** Where a command re-fetches after a
  list because the list is a summary, serving the full record from both routes lets emitting the
  summary pass.
- `test/unit/sealed-box.test.ts` opens each box with libsodium through `php -r`; nothing can open
  its own sealed box.
- A path only reachable in a TTY (a `*:list` hand-off) can't be feature-tested headlessly;
  `ip:addresses --region=nowhere` is the headless path to a bare `this.exit()`.

## The spec

`openapi/cloud-api.json` is vendored. `openapi/normalize.mjs` fixes upstream bugs and prints each,
so it goes quiet when upstream fixes them:

1. Database `config` discriminators map to schemas never emitted.
2. Conditional field groups serialize as a property named `""`; left alone, fields like
   `environment_variables` and websocket `key`/`secret` vanish from the types.
3. `null` entries in `required`.
4. Request schemas that disagree with the API: `StoreDatabaseRequest.version` keeps `required` and
   loses its impossible `[""]` enum; `polling_interval` is added to create and update.
5. Enums copied inline into each parameter lose their name, and only a named schema gets a
   `*Values` array. The metrics `period` is lifted back into `MetricPeriod`, and the gateway's
   narrower one into `ModelGatewayPeriod`.
6. The Model gateway top-up answers `202` with the credits, not a bare `200` object, and its
   `threshold_cents` is required only with `auto_top_up`.
7. The Model gateway key `GET`s lost `include`, though the list still says to include
   `environments` and both answers still carry them; `include=environments` is restored.
8. Some answers lost their body. Writes that declare a bare `object` (bucket keys, restores,
   snapshots, environments) get their JSON:API document back from `RESOURCE_RESPONSES`; the
   environment logs, typed as an array of strings with no `meta`, get `NormalizedLogResource` and
   `meta.cursor` back.

**Correct a schema; don't relax it.** Making `version` optional once hid a bug where every
`database-cluster:create` failed.

- **`openapi/generate.mjs`**, not the `openapi-typescript` binary: only it reaches the `transform`
  hook, so `format: binary` types as a file and the avatar upload needs no cast.
- **`enumValues`** emits every enum as a runtime array (`phpVersionValues`), hence `schema.ts`, not
  `.d.ts`. Where no endpoint serves a list, prompts read the array.
- **`src/api/undocumented.ts`** declares routes the spec lacks: `/ip`, `/cli/auth-sessions` and
  `/exchange`, and the two `code-executions` routes. Delete an entry when the spec catches up.

### Spec drift

`pnpm run spec:drift` compares the vendored spec with the live one;
`.github/workflows/spec-drift.yml` wraps it and is manual only. Its agent steps stay inert until
`ANTHROPIC_API_KEY` is set.

- **Compare canonicalized leaves, not files.** A re-serialization once produced a 32,000-line diff
  for one reworded sentence. `description`, `summary`, `title` and `example` are reported and
  otherwise ignored.
- After a refresh, regenerate and run `verify`; a broken request body shows as a type error naming
  the command and field.
- **A changed operation is a fix; a new one is a proposal.** Changes get an ordinary PR. New
  operations group by topic into one draft each.
- Endpoints that have always been in the spec with no command are not reported.

## Command notes

### `deploy` and `ship`

They hand off to each other: `deploy` with no application hands off to `ship`, and `ship` ends by
handing off to `deploy`.

- **`ship` emits its summary before handing off**, because `deploy` ends the process on a JSON run.
- **`deploy` polls on two clocks**: the display ticks at 1000ms, the status is re-read every third
  tick, and the view redraws at the spinner's 80ms. Headless, it prints a line per status _change_.
- **`ship -n` provisions billable infrastructure** — an application, a database cluster, and a
  WebSocket cluster if Reverb is installed. That is what the command is.
- **`deploy -n` never hands off to `ship`**, so a CI job against an unknown checkout can't quietly
  create a database cluster. It emits the redirect payload and exits non-zero. Interactively it
  asks.
- **A deployment can come back queued.** While an environment's resources are still provisioning
  (a deploy straight after `ship`), the API answers 202 with a queued deployment: its own id, not
  a deployment. `startDeployment` says which it got; `awaitQueuedDeployment` polls every 5s until
  Cloud starts the real one or gives up, which ends the command. `--no-wait` stops at the queued
  id. `environment:vanity-domain --deploy` waits the same way.
- Interactive `ship` offers Octane and Inertia SSR only when `composer.json` has the package, and
  WebSockets when the project has Reverb or a Pusher server SDK in any runtime (`speaksPusher`).
  Headless `ship` decides: scheduler on, Octane if present, a Dev-preset database cluster for
  Laravel only (other stacks get one when `--database` or `--database-preset` names it, and
  `--database=none` refuses it, as with `new`), WebSockets only if Reverb is installed, since a
  Pusher SDK may be talking to Pusher itself.
- **The default database is MySQL, or Postgres where `/databases/types` doesn't list MySQL for the
  region** (`DEFAULT_WORD` and `inRegion` in `src/core/provision.ts`), for `ship` and `new` alike.
  A type someone named is never swapped.
- **Cloud turns scale to zero on for a new environment.** Interactive `ship` ticks it, and leaving
  it unticked sends `hibernation_timeout: null`. Headless `ship` leaves it on unless `--queue` puts a
  worker or Horizon on the app cluster, which would stop while it sleeps.
- **A queue is Laravel-only and never assumed.** Interactive `ship` offers one to a Laravel app,
  ticked when its `app/` holds a `ShouldQueue` class, then asks which (`src/core/queue-worker.ts`
  recommends one from Horizon, the AWS SDK or `QUEUE_CONNECTION`). Headless `ship` creates one only
  for `--queue`, and refuses that flag outside Laravel before creating anything. With no queue and
  queued jobs, the summary carries a `suggestions` entry naming the commands that would add one.
- **`--database` takes a word** (`postgres18`, `mysql`). `ALIASES` in `src/core/provision.ts` maps
  it to a type and a major, filtered against what `/databases/types` offers.
- **"Please wait a few seconds"** when attaching a new database is retried, not reported.
- `src/core/env-file.ts` subtracts Laravel's stock `.env` keys, so the multiselect offers only what
  someone added.

### `new`

- **Cloud creates the repository and starts the first deployment**; `starter_kit` on
  `POST /applications` is what asks for both. The kits come from the spec's `StarterKit` enum, and
  `src/core/starter-kits.ts` gives each a label.
- **Everything that can be refused is refused before anything is created**: the clone path, the
  `--database` word, the type against `/databases/types`, and `--database-preset`. Once the
  application exists so does its repository, and a second run can't reuse the name.
- **A database means a second deployment.** The first one starts before the database exists, so
  `new` attaches it once that deployment ends and deploys again. Laravel kits get the default database
  unless `--database=none`; other kits get one only when `--database` names it. `laravel-go` and
  `laravel-rust` are not Laravel kits: the API reports them as frameworks of their own.
- **It finishes the clone whatever happened to the deployment**, then exits 1 if either failed. The
  payload says which: `path` is null when the clone failed, and `failure_reason` carries the
  deployment's reason, the clone's, or both.
- **The site-readiness wait is only for a person.** Nothing in the payload reports it, so a JSON run
  doesn't sit through it.
- **The clone prefers `gh repo clone`** when the GitHub CLI is signed in, since the repository is
  private; otherwise plain `git clone` over HTTPS. The feature test points git at a local bare
  repository with `url.insteadOf` and keeps `gh` signed out.

### `deploy:monitor`

- **The view owns the clock and keys; the caller owns fetching.** `deployMonitor` takes a
  `poll` closure. Copy this split for every future monitor.
- **A finished deployment goes to `ui.block`**, so a session that watched three leaves three boxes.
- **It reports only what it watched.** A deployment already finished at start counts as nothing;
  only one seen running is followed by id.
- **The give-up clock is an idle timer**, reset whenever something is happening. `Stops watching
  in 04:32` shows only when idle.
- No `ensureRemoteGitRepo` and no hand-off to `ship`: watching is passive.
- `--timeout` is in seconds, default 300. Zero means "don't wait", not "don't look".

### `command:run`

- The poll loop runs inside `ui.task`; the ending is a `callout` typed by outcome with the command,
  duration, exit code, output and failure reason.
- **`commandStatusLabel` takes the last dotted segment** (`command.success` → `Success`). Never
  apply that to deployment statuses, where `deployment.succeeded` and `build.succeeded` differ.
- **`--copy-output` copies before JSON is emitted**, and says so after the callout.
- **Long output arrives cut.** With `outputTruncated`, `output` is only the tail (or null) and
  `outputUrl` is a short-lived link to the whole of it. `command:get` and `command:run` warn with
  the link; `--copy-output` still copies only what was sent.
- **`src/core/local-commands.ts` completes local commands only when the checkout is the
  application's** — by `.cloud/config.json`, then by the git remote matching `repositoryFullName`.
  It reads Artisan / Symfony console, `package.json` scripts, `deno.json` tasks, Django's
  `manage.py`, Rails' `bin/rails -T` and a Rust package's binaries (no prefix: Cloud puts them on
  the `PATH`). Framework boots run with no shell, a five-second timeout, and under a spinner.
- **With no checkout, the prompt opens empty.** The API doesn't report a runtime, and a wrong
  prefix is worse than none.
- **No fixed suggestions** beyond what the project lists.
- **`--history` seeds the prompt**, it doesn't answer it.

### `environment:logs`

- **Log lines go to `ui.block`, then `ui.writeAbove`**, never a cursor-rewind footer, which corrupts
  on resize or wrap. `writeAbove` extends the last block, so tail batches read as one log.
- **The cursor only reaches back.** A page is the window's newest entries, oldest first, and
  `meta.cursor` fetches the page before it. Polling with it returns nothing new, ever, so a tail
  polls a window starting at the newest entry shown and drops what it already showed in that
  second (`since` in `src/core/environment-logs.ts`). Each poll walks back through its own window,
  so a burst of more than a page arrives whole.
- **Dense lines, not boxes:**

  ```
  2026-09-16 08:49:12 UTC INFO [ACCESS] GET /checkout · 200 · 12ms
  2026-09-16 08:49:15 UTC INFO [APPLICATION · production] User logged in
  2026-09-16 08:49:17 UTC ERROR [EXCEPTION]
    Call to a member function format() on null
    RuntimeException (500)
  ```

  The channel sits in the bracket. The message sits beside the header only while it fits;
  otherwise it goes underneath, indented. Wrapping is at characters (`wrap`), since log text is machine text.

- **No natural-language dates.** `--from`/`--to` take an absolute moment or `30m`, `2h`, `3d`,
  `1w`; anything else is refused. A relative `--from` counts back from `--to`.
  `src/core/time-window.ts`.
- **An empty first window doesn't end `--live`.**
- **Filters ride along on every tail poll**, so `--live --query=…` stays narrowed. `--type` is
  refused before any request.
- **A run hands its cursor back.** `--json` is `{"logs": [...], "cursor": ...}`, with an empty
  API cursor read as `null`, and `--cursor` fetches the older page. A person gets that run
  spelled out, window pinned and filters kept, since the default window moves with the clock.
- **`--tail` is the last N, not a page.** It walks back as many pages as N needs and hands back no
  cursor, which would skip whatever the tail left off.

### `tinker`

- **A code execution is not a command.** Separate endpoints
  (`POST /environments/{environment}/code-executions`, `GET /code-executions/{codeExecution}`),
  ids prefixed `cexe-`, declared in `src/api/undocumented.ts`. They share `CommandStatus`, so
  `statusIsFinished` takes a status.
- **The resource has no `code`**; the model takes it from the caller.
- **Stop when the execution finishes or output arrives**, whichever first — output stays null
  until a log file exists.
- **A 422 is a message, not an end.** In a session it prints field by field and the loop goes on.
- **`--editor` opens a scratch file and runs it on every save.** `src/core/editors.ts` maps names
  to URL schemes (the same set as Laravel's dump handler), so opening is just `openUrl`.
- **Bare `--editor` means `VISUAL`, then `EDITOR`, then a picker.** oclif can't take a valueless
  string flag, so `valuelessEditor` rewrites a bare `--editor` (last, or followed by a flag) to
  `--editor=` before parsing. Only that case: `--editor env-1` is a value. Tested in
  `test/unit/valueless-editor.test.ts`. Don't add a second flag for this.
- **`src/core/tinker-file.ts`'s numbers are measured**: 500ms before the first look, 100ms
  between, a two-second grace after a save. The open-file check is `lsof`, then `/proc/*/fd` on
  Linux, and "always open" on Windows. Don't tighten a number without watching a real editor.

### `auth` and tokens

- `auth` serves one page on localhost; Cloud redirects back with a one-shot code, exchanged for one
  token per organization.
- **The port scan starts at 49513**, because the port builds the redirect URI and Cloud may only
  accept known ones. Never switch to `port: 0`.
- **The exchange carries a PKCE verifier, and the callback must carry the `state` the API
  returned with the session** (`pkce` in `src/core/auth-server.ts`; the state is the session's
  URI token). The port is predictable, so any page in the browser can hit it; without the
  verifier, a code from someone else's login signs you into their organization, and without the
  state, a stray request ends the wait. A request without the right `state` gets the failure page
  and the wait goes on. Never fall back to waiting when the API returns no `state` — that is
  accepting a code from anyone.
- **Accepted risk, not a finding:** the server binds a session to the first account that views
  it, so a URI token learned afterwards cannot be used to complete it. What is left is a token
  leaked _before_ that first view, which is moments after the CLI opens the browser. CLIs that
  predate PKCE stay exposed until the server refuses sessions without a challenge; that is a
  rollout step, also not a finding here.
- **The success page sends `Connection: close`** and the server waits for the response to finish;
  closing early resets the connection.
- **Tokens are keyed by organization.** Signing in again replaces that organization's token; a
  token the API rejects is dropped.
- **A rejected token doesn't take down the command.** `auth:token --list` leaves its Organization
  cell empty instead of failing.
- **`auth:token --remove` labels each token with its organization**, at one
  `GET /meta/organization` per token.
- `writeWarningJson` puts `{"warning":true,…}` on stderr; `auth:token --add` uses it when the env
  var outranks the saved token.

### `docs` and `docs:read`

- **Two commands, two shapes.** `docs` emits an array of hits; `docs:read` emits one
  `{page, title, url, markdown}`. One command guessing whether its argument was a page or a query
  would hand an agent either shape.
- **Search goes through the docs site's MCP endpoint** (`laravel.com/cloud/docs/mcp`, tool
  `search_laravel_cloud`), not the `.well-known/search` the pages advertise: that answers one
  markdown document, split on `##` headings that section content also uses. Each MCP hit is
  `Key: value` text; a hit with no title or link is refused, not emitted blank.
- **Pages are Mintlify's `.md`**, the page path plus `.md`. `markdown` is emitted as served; only
  the view strips the front matter, the agent note under it, and the `#` title the header repeats.
- **A person gets one full-screen view** (`src/ui/views/docs.ts`), off the timeline like
  `watchtower`: search as you type, Enter reads, Escape goes back. It opens a page at the heading
  the hit names. Markdown is drawn by Baton's `@laravel/baton/markdown`, which needs `marked` in
  Cloud's `dependencies`.
- **Links are followed in place.** Tab moves between the links on screen, Enter follows one: a page
  of these docs (`docsTarget`, under either docs root) opens in the view, `#anchor` scrolls to the
  heading Baton's `markdownDocument` names by that slug, and anything else opens in the browser.
  Escape walks back through what was followed. Mouse clicks are the terminal's, so they go to the
  browser.
- **They only `open`**, since the docs are public. `CLOUD_DOCS_URL` points them at a stub;
  `CLOUD_BASE_URL` can't, as its `/docs` only redirects. Recordings live in `test/recordings/`,
  outside `test/feature`, which the command audit reads as tests.

### `completions`, the not-found hook, `skills:install`

- **`completions` is Baton's `Completions` command**, subclassed only to take Cloud's global flags.
  It generates scripts from `this.config.commands` for zsh, bash and fish (Baton's
  `src/completions.ts`) and writes them where the shell already reads. Key aliases by id —
  oclif lists each alias twice. zsh's `_arguments` needs `\\` on every line but the last; check
  with `zsh -n`.
- **Don't add `@oclif/plugin-autocomplete` back.** Wrong command name, no fish, powershell errors
  on `:`, and it installs into oclif's cache. `@oclif/plugin-commands` stays; the surface diff reads
  `cloud commands --json`.
- **Baton's `commandNotFound` replaces `@oclif/plugin-not-found`**, so the error draws on our
  timeline and no second prompt library reads stdin. `src/index.ts` exports it as
  `COMMAND_NOT_FOUND`, declared in `package.json` under `oclif.hooks`. Exit code 127. Suggestions
  cap at edit distance `max(2, length / 3)`. With none to offer it points at `cloud --help`.
- `skills:install` downloads `laravel/agent-skills` at run time. Skip and `--force` write files
  byte-identical to the archive.

### Run as `laravel cloud`

- **The Laravel CLI runs Cloud as an extension**, `laravel cloud <command>`, with `LARAVEL_CLI`
  naming the running `laravel`. Without `LARAVEL_CLI`, nothing changes.
- **The `init` hook in `src/core/laravel-cli.ts` renames the CLI for what oclif draws itself.** It
  sets `bin` to `laravel cloud`, which Baton's help, examples and not-found suggestions read, keeps
  `cloud` in `binAliases` so `CLOUD_*` variables still apply, and makes `--version` print
  `Laravel Cloud <version>`: the Laravel CLI reads a version as the last word.
- **A running command never sees that rename.** oclif hands it a Config loaded again from
  `package.json`, so `this.config.bin` is `cloud` there. That is why copy uses `cloud()`, and why
  `completions` keeps writing scripts for `cloud`.
- **Help text comes from the manifest, built as `cloud`.** `renameInHelp` rewrites
  `cloud <command id>` in descriptions, summaries and flag descriptions at `init`, once per text
  even though an alias shares its command's flags. Prose that says "cloud" is left alone.
- **The hook is a build entry of its own, `dist/laravel-cli.js`.** oclif loads it before printing
  `--version`, and through `dist/index.js` that loaded every command and doubled the time. Keep
  `laravel-cli.ts`'s imports type-only; `check:dist` fails on any import, and runs `--version` and
  an alias's help under `LARAVEL_CLI`. `bin/dev.ts` and `sourceConfig` map the entry to its source.
- **Under `LARAVEL_CLI`, `self-update` refuses, whichever copy runs**, as the Laravel CLI asks of
  its extensions. `howToUpdate` (`src/core/self-update.ts`) names the way out by where the copy
  lives: `laravel extension upgrade cloud` only for `~/.laravel/extensions/cloud`, the one copy it
  upgrades; the application's package for a copy under `LARAVEL_PROJECT_ROOT/node_modules`; the
  global installer's own command for one on the PATH. The update notice stays quiet only for the
  Laravel CLI's copy and gives the same advice otherwise.
- **`completions` refuses under `LARAVEL_CLI`.** Its scripts complete `cloud`, which an extension
  install doesn't put on the PATH, and nothing here can complete `laravel cloud`.

### Repositories

- **`src/core/remote-repo.ts` offers to create a repository** for `dashboard`, `browser` and `ship`:
  `git init` if needed, then `gh` or `glab`, then commit and push. `repository-creators.ts` lists a
  driver only when its CLI is installed and signed in. No self-hosted GitLab: with no remote there
  is no host.
- **Not in `application:create`**, which records where code lives and doesn't need to push.
- **`dashboard` honors its `{application}` argument.**

### Other commands

- **`self-update` reads the installer from `process.argv[1]` before and after resolving links**
  (`src/core/self-update.ts`): pnpm's real path is the shared store, so only the shim target says
  global. It refuses anything it can't place rather than guess.
- **The update notice is ours, not `@oclif/plugin-warn-if-update-available`**, which printed on
  every run, JSON included. `CloudCommand.open` shows it to a person at most once a day; a
  detached child checks the registry, so no command waits on it (`src/core/update-notice.ts`).
- **Region lookups are three modules**: `cache-types.ts` (`/caches/types`), `regions.ts`
  (`/meta/regions`), `default-region.ts` (the region an organization uses most).
- **`environment:update`** attaches `--database-id`, `--cache-id`, `--websocket-application-id` via
  `src/core/attachments.ts`. A parent cluster is asked about only when more than one has anything
  in it. The empty option detaches.
- **`environment:update --bucket-keys` replaces every attached bucket**, because the API does, and
  doesn't say which key or disk an attached one uses, so nothing can be merged. It takes
  `KEY_ID:DISK[:default]` entries; with buckets already attached it needs `--force`, which stands
  in for the usual update confirmation. `bucketIds` comes from the `buckets` include.
- **`browser` and `deploy --open` open the primary custom domain** once its hostname and SSL both
  verify (`siteUrl` in `src/models/environment.ts`), and the vanity domain until then. `url` stays
  the vanity domain.
- **`managed-queue:create` sends a visibility or shutdown timeout only when one is given**, and
  `ship` sends neither: Cloud applies custom values only with the advanced managed queues
  entitlement and chooses its own otherwise. An empty answer stays null, so a 422 elsewhere doesn't
  ask again.
- **A 401 says what to do**: check `LARAVEL_CLOUD_TOKEN` when it supplied the token, otherwise
  `cloud auth` (`rejectedToken` in `src/api/client.ts`).
- **`feedback` posts to `/feedback`**, 20 a day per organization and per user; a 429 turns
  `Retry-After` into the wait.
- **`application:update --avatar`** is a second, multipart request after the PATCH, under its own
  spinner (`src/core/avatars.ts`). No `.ico` or `.svg`: converting needs a native image library.
  Stock Laravel icons are skipped by digest against `assets/stock-avatars/`.
- **`application:update` prompts for the Slack channel**, since it is in the multiselect.
- **`environment:list` draws the Application box once.**
- **`database:open` percent-encodes credentials** with `encodeURIComponent`. A form encoder writes
  a space as `+`, which is a literal plus in userinfo. The protocol must be `mysql` or `postgres`.
- **Point-in-time restore is offered only when the cluster's `supportsPitr` says so**, and the
  picker starts at its `earliestRestoreTime` (retention is the fallback). A cluster with neither
  history nor snapshots is told to take one.
- **`Domain.dnsRecords` is an object keyed by stage**: `ssl` is an array; `dcv`, `origin`,
  `origin_cname` and `pre_verification` are each a record or null. Never read it with
  `undeclaredArray`, which answers `[]` for anything that isn't an array.
- **Headless `managed-queue:create` doesn't install the AWS SDK**; a confirm defaulting with nobody
  there would run `composer require` on silence.
- **`model-gateway-key:create` prints the key to a person whatever `--show-sensitive` says**, as
  `database-user:create` does its password. `model-gateway-key:revoke` is the `DELETE`: the API
  and dashboard call it revoking, and a revoked key stays listed for 14 days. `--save-env` writes it
  as `LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY`, the name Cloud injects, into the env file that wins
  locally (`.env.local` where `envFiles` reads it last), and warns when Git doesn't ignore that file.
  Without the flag, a person is asked, but only for an external key and only where an env file
  exists; replacing a saved key defaults to no, since the old one is lost.
- **`model-gateway:top-up` charges the organization's card**, so a headless run needs `--force`.
  Amounts are dollars on the command line and cents on the wire. Without `--auto-top-up`, automatic
  top-up stays as it was, at its threshold; the API sets the automatic amount to the one bought.
- **A Model gateway key's budget is dollars on the command line and cents on the wire**, as with
  top-ups. `model-gateway-key:update --no-budget` sends `budget_cents: null`, which is how the API
  removes it; leaving the field out keeps the current one. The budget fields were added to the
  vendored spec by hand from Cloud's `ModelGatewayKeyResource`, since no export carries
  `/model-gateway/*`.
- **Webhook endpoints' id prefix is not documented**, so `resolveWebhookEndpoint` tries anything
  that isn't a URL as an id and otherwise matches the environment's endpoints by `url`, the human
  handle. Their routes were patched into the vendored spec from the live one.
- **`webhook-endpoint:create` and `:rotate-secret` print the signing secret to a person whatever
  `--show-sensitive` says**, as `database-user:create` does its password: the API sends it only
  then. A JSON run masks it unless asked, and warns. A rotation is destructive (`--force`
  headless): the old secret stops working at once.
- **`webhook-endpoint:test` exits 1 when the ping failed or was blocked**, as `command:run` does
  when its command fails; the delivery is still the payload.
- **`bucket-key:create` prints the secret access key** — the only time it is ever shown.
- **`database-user:create` prints the password to a person whatever `--show-sensitive` says**:
  the API sends it once, and a masked one is lost. A JSON run masks it unless asked, and warns.
- **A cluster's superuser is Cloud's.** `database-user:update` and `:delete` leave it out of the
  picker and refuse it by name. The API replaces both `type` and `databases` on every update, so
  the field not being changed is sent as it is now. `--no-databases` is how an empty list is said;
  an omitted `--database` is no answer.
- **Secrets are sealed boxes.** `src/core/sealed-box.ts` builds libsodium's
  `sodium_crypto_box_seal` on `@noble/*`, imported dynamically from `secret-key.ts`.

## House style

- **American spelling everywhere** — copy, comments, identifiers, this file. The only exception is
  a wire value: `DeploymentStatus` keeps `'cancelled'`.
- Enforced by lint: no inline `if` (`curly`); blank lines around declarations, control flow and
  returns (`tools/oxlint-plugin-house-style.js`). Consecutive `const`/`let` may group.
- Single-expression helpers are arrows; anything with statements is a `function` declaration, so
  helpers can sit below their caller.
- Comments explain **why**. A stale comment is worse than none.
