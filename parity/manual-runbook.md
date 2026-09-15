# Manual runbook

What only a person can check: that a flow reads well, that the API accepts what we send, and that
the thing we said we created exists. `verify` and `audit` cover the rest.

Nothing here has ever been executed against a real API. Every create, update and delete was written
against the spec and the PHP, and typechecks — which is not the same as working.

## Before starting

Pick a throwaway organisation. Several steps cost money (a database cluster, a dedicated cluster,
an instance) and several are slow to provision. Work top to bottom: each section needs the one
above it.

```sh
pnpm run build                       # dist is what bin/run.js runs
export CLOUD_ORG=<slug>              # if you want to pin it
```

Two passes per command, and they exercise different code:

- **`-n` with flags** — the headless path. Form fallbacks, the structured stderr JSON on a 422,
  exit codes. This is the contract agents read.
- **no flags, interactively** — the prompt order, defaults, wording, and what gets announced.

Compare against the PHP freely: `php ~/Dev/cloud-cli/cloud <same command>` reads the same config
file, so both see the same organisations and tokens.

## 0. Auth — do this first and do it slowly

`/cli/auth-sessions` and its exchange sibling are **not in the spec**. Both request and response
shapes were transcribed from the PHP by hand and have never been sent.

- [x] `cloud auth` — browser opens, page comes back with the success HTML and not a connection
      reset, token lands in `~/.config/cloud/config.json`
- [x] the PHP CLI can then use what we wrote: `php ~/Dev/cloud-cli/cloud application:list`
- [x] `cloud auth:token`, `cloud auth:token --add`
- [x] Ctrl-C while "Waiting for authentication..." is up — exits 130, no orphaned listener

## 1. Application

- [x] `application:create` interactively, then `--json -n` with every flag
- [x] `application:get`, `:list`
- [x] `application:update --name` — reports the change, confirms, then writes
- [x] `application:update` with no flags — multiselect, then each field in turn
- [x] **`--avatar`** — never run. Local path and a URL. Check the image actually changes in the
      dashboard, not just that the request returned 200
- [x] **`--source-provider`** — and a bad value, which should fail with `Unknown source provider [x]`
- [ ] from inside a repo with a `public/favicon.png`: the avatar prompt offers it by relative path

## 2. Environment

- [ ] `environment:create`, `:get`, `:list`, `:delete`
- [ ] `environment:variables` — set, and confirm a value is masked in `--json` without
      `--show-sensitive`
- [ ] **`--database-id` / `--cache-id` / `--websocket-application-id`** — never run. Come back to
      these after sections 3, 4 and 8 exist. Check the detach option appears only once something is
      attached, and that the cluster question is skipped when only one cluster has contents

## 3. Database

- [ ] `database-cluster:create` — slow; start it early
- [ ] `database-cluster:get`, `:list`, `:update`
- [ ] `database:create`, `:get`, `:list`, `:delete`
- [ ] `database:open` — opens the right client with the right credentials
- [ ] `database-snapshot:create`, `:get`, `:list`, `:delete`
- [ ] `database-restore:create` — both `--snapshot` and `--point-in-time`
- [ ] `database-cluster:delete` last

## 4. Cache

- [ ] `cache:types`, then `cache:create`, `:get`, `:list`, `:update`, `:delete`
- [ ] `cache:get --json` — connection credentials masked; `--show-sensitive` reveals them

## 5. Bucket

- [ ] `bucket:create`, `:get`, `:list`, `:update`, `:delete`
- [ ] `bucket-key:create` — **the secret access key is printed once and never again.** Confirm the
      block appears; this was missing until the third audit pass
- [ ] `bucket-key:get`, `:list`, `:update`, `:delete`

## 6. Domain

- [ ] `domain:create`, `:get`, `:list`, `:update`, `:delete`
- [ ] `domain:verify`

## 7. Instance and what runs on it

- [ ] `instance:sizes`, then `instance:create`, `:get`, `:list`, `:update`, `:delete`
- [ ] `instance:update --min-replicas 3` — the PHP sends `3`, not `"3"`. Watch the request
- [ ] `background-process:create`, `:get`, `:list`, `:update`, `:delete`
- [ ] `managed-queue:create`, `:pause`, `:resume`, `:purge`, `:set-default`
- [ ] `managed-queue:failed-jobs` — the only table with row actions: `r` retry, `d` delete,
      Enter for detail

## 8. WebSockets

- [ ] `websocket-cluster:create` — it sends a hard-coded `type: reverb` the PHP hides inside its
      request class. A 422 here means that is wrong
- [ ] `websocket-cluster:get`, `:list`, `:update`, `:delete`
- [ ] `websocket-application:create`, `:get`, `:list`, `:update`, `:delete`
- [ ] `websocket-application:get --json` — `secret` masked, **`key` not masked**

## 9. Secrets

The sealed box is round-tripped against PHP's `sodium_crypto_box_seal_open` in the unit tests, but
Cloud has never opened one of ours.

- [ ] `secret:create`, then attach it and confirm the application can read the value back
- [ ] `secret:update`, `:get`, `:list`, `:delete`
- [ ] `environment-secret:attach`
- [ ] headless 422 with a wrong value: stderr JSON shows `*****`, not the secret

## 10. Everything else

- [ ] `dashboard`, `browser` — and in a directory with no remote, the offer to create one
- [ ] `usage`, `ip:addresses`, `dedicated-cluster:list`, `repo:config`
- [ ] `deployment:get`, `:list`, `command:get`, `:list`
- [ ] `skills:install`, `--force`, and the skip path
- [ ] **`completions`** — never actually tab-completed. Install for zsh, bash and fish and press
      Tab on `cloud app<TAB>` and `cloud application:update --<TAB>`

## Teardown

Delete downward: instances and processes, then environments, then the clusters, then the
application. A dedicated cluster and a database cluster keep costing until they are gone.
